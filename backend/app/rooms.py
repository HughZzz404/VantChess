"""Two registered players share an invitation and start exactly one game."""

from datetime import datetime
from secrets import choice
from typing import Annotated, Literal
from uuid import UUID, uuid4

import chess
from fastapi import APIRouter, Header, Request
from pydantic import BaseModel, Field, StrictBool
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.accounts import CurrentUser, Database, Input, digest
from app.errors import ApiError, RequestError
from app.models import Game, GamePlayer, Room, User

router = APIRouter(
    prefix="/rooms",
    tags=["对弈房间"],
    responses={s: {"model": ApiError} for s in (401, 403, 404, 409, 422)},
)
Color = Literal["white", "black"]
Control = Literal["3+0", "5+0", "10+0", "10+5", "15+10"]


class Options(Input):
    color: Color = "white"
    time_control: Control = "10+0"


class Seat(BaseModel):
    name: str
    ready: bool


class RoomInfo(BaseModel):
    id: UUID
    code: str
    invite_url: str
    color: Color
    time_control: Control
    white: Seat | None
    black: Seat | None
    game_id: UUID | None


class Ready(Input):
    ready: StrictBool


def opposite(color: str) -> str:
    return "black" if color == "white" else "white"


def invitation(room_id: UUID, code: str) -> str:
    return digest(f"invite:{room_id}:{code}").hex()


def describe(db: Database, room: Room, user: CurrentUser) -> RoomInfo:
    host = Seat(name=db.get(User, room.host_id).display_name, ready=room.host_ready)
    guest = (
        Seat(name=db.get(User, room.guest_id).display_name, ready=room.guest_ready)
        if room.guest_id
        else None
    )
    return RoomInfo(
        id=room.id,
        code=room.code,
        invite_url="/play#invite=" + invitation(room.id, room.code),
        time_control=room.time_control,
        color=room.host_color if user.id == room.host_id else opposite(room.host_color),
        white=host if room.host_color == "white" else guest,
        black=host if room.host_color == "black" else guest,
        game_id=db.scalar(select(Game.id).where(Game.room_id == room.id))
        if room.state == "started"
        else None,
    )


def new_room(db: Session, host_id: UUID, data: Options, key: bytes) -> Room:
    room = None
    minutes, increment = map(int, data.time_control.split("+"))
    while not room:
        room_id = uuid4()
        code = "".join(choice("23456789ABCDEFGHJKLMNPQRSTUVWXYZ") for _ in range(8))
        room = db.scalar(
            insert(Room)
            .values(
                id=room_id,
                host_id=host_id,
                key_digest=key,
                code=code,
                invite_digest=digest(invitation(room_id, code)),
                host_color=data.color,
                initial_sec=minutes * 60,
                increment_sec=increment,
            )
            .on_conflict_do_nothing(index_elements=[Room.code])
            .returning(Room)
        )
    return room


def start_game(db: Session, room: Room, now: datetime) -> Game:
    room.guest_ready = room.host_ready = True
    room.state = "started"
    game = Game(
        room_id=room.id,
        source="platform",
        status="playing",
        result="*",
        initial_fen=chess.STARTING_FEN,
        current_fen=chess.STARTING_FEN,
        time_control=room.time_control,
        played_at=now,
        running_since=now,
        white_ms=room.initial_sec * 1000,
        black_ms=room.initial_sec * 1000,
    )
    db.add(game)
    db.flush()
    for color, uid in [
        (room.host_color, room.host_id),
        (opposite(room.host_color), room.guest_id),
    ]:
        db.add(
            GamePlayer(
                game_id=game.id,
                user_id=uid,
                color=color,
                name_in_record=db.get(User, uid).display_name,
            )
        )
    return game


@router.post("", status_code=201, summary="创建邀请房间")
def create(
    data: Options,
    db: Database,
    user: CurrentUser,
    idempotency_key: Annotated[str, Header(min_length=1, max_length=128)],
) -> RoomInfo:
    key = digest(f"{user.id}:{idempotency_key}")
    room = db.scalar(select(Room).where(Room.key_digest == key).with_for_update())
    if room:
        if (
            room.host_id != user.id
            or room.state == "closed"
            or (room.host_color, room.time_control) != (data.color, data.time_control)
        ):
            raise RequestError(409, "KEY_CONFLICT", "请重新创建房间")
    else:
        room = new_room(db, user.id, data, key)
    result = describe(db, room, user)
    db.commit()
    return result


class ByCode(Input):
    code: str = Field(pattern=r"^[a-zA-Z0-9]{8}$")


class ByInvite(Input):
    invite: str = Field(pattern=r"^[a-f0-9]{64}$")


def missing():
    return RequestError(404, "ROOM_NOT_FOUND", "房间不存在或已关闭")


@router.post("/join", summary="凭房间号或邀请加入")
def join(data: ByCode | ByInvite, db: Database, user: CurrentUser) -> RoomInfo:
    where = (
        Room.code == data.code.upper()
        if isinstance(data, ByCode)
        else Room.invite_digest == digest(data.invite)
    )
    room = db.scalar(select(Room).where(where).with_for_update())
    if not room or room.state == "closed":
        raise missing()
    if user.id == room.host_id:
        raise RequestError(409, "OWN_ROOM", "不能加入自己的第二个席位")
    if room.guest_id and room.guest_id != user.id:
        raise RequestError(409, "ROOM_FULL", "房间已满")
    room.guest_id = user.id
    result = describe(db, room, user)
    db.commit()
    return result


def member(db: Database, user: CurrentUser, room_id: UUID, *, lock=False) -> Room:
    room = db.get(Room, room_id, with_for_update=lock)
    if not room or room.state == "closed" or user.id not in (room.host_id, room.guest_id):
        raise missing()
    return room


class ActiveRoom(BaseModel):
    id: UUID
    code: str
    time_control: Control
    game_id: UUID | None


@router.get("", summary="找回最近的待开局房间和进行中的对局")
def active(db: Database, user: CurrentUser) -> list[ActiveRoom]:
    rows = db.execute(
        select(Room, Game.id)
        .outerjoin(Game, Game.room_id == Room.id)
        .where(
            (Room.host_id == user.id) | (Room.guest_id == user.id),
            (Room.state == "waiting") | (Game.status == "playing"),
        )
        .order_by(Room.updated_at.desc())
        .limit(20)
    )
    return [
        ActiveRoom(id=r.id, code=r.code, time_control=r.time_control, game_id=g) for r, g in rows
    ]


@router.get("/{room_id}", summary="查看准备状态和棋局")
def details(room_id: UUID, db: Database, user: CurrentUser) -> RoomInfo:
    return describe(db, member(db, user, room_id), user)


@router.put("/{room_id}/ready", summary="更新自己的准备状态")
def ready(
    room_id: UUID, data: Ready, db: Database, user: CurrentUser, request: Request
) -> RoomInfo:
    room = member(db, user, room_id, lock=True)
    if room.state == "started":
        if not data.ready:
            raise RequestError(409, "ALREADY_STARTED", "对局已开始")
        return describe(db, room, user)
    if not room.guest_id:
        raise RequestError(409, "WAITING_FOR_PLAYER", "请等待对手加入")
    if user.id == room.host_id:
        room.host_ready = data.ready
    else:
        room.guest_ready = data.ready
    if room.host_ready and room.guest_ready:
        start_game(db, room, request.app.state.now())
    result = describe(db, room, user)
    db.commit()
    return result


@router.delete("/{room_id}/seat", status_code=204, summary="开局前离开并重置双方准备")
def leave(room_id: UUID, db: Database, user: CurrentUser) -> None:
    room = member(db, user, room_id, lock=True)
    if room.state == "started":
        raise RequestError(409, "ALREADY_STARTED", "对局已开始")
    if not room.guest_id:
        room.state = "closed"
    elif user.id == room.host_id:
        room.host_id = room.guest_id
        room.host_color = opposite(room.host_color)
    room.guest_id = None
    room.host_ready = room.guest_ready = False
    db.commit()
