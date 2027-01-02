"""Private library of imports and completed platform games."""

from datetime import date, datetime
from typing import Annotated, Literal, NamedTuple
from uuid import UUID

import chess
import chess.pgn
from fastapi import APIRouter, Query, Request, Response
from pydantic import BaseModel
from sqlalchemy import Date, cast, func, select, tuple_
from sqlalchemy.orm import aliased

from app.accounts import COOKIE, CurrentUser, Database, lookup
from app.board import Position
from app.errors import ApiError, RequestError
from app.imports import Side, read_batch
from app.models import Game, GameImport, GamePlayer, Move
from app.notation import Result, Step

router = APIRouter(tags=["棋谱"], responses={s: {"model": ApiError} for s in (401, 404, 422)})


class Summary(BaseModel):
    id: UUID
    event: str
    white: str
    black: str
    side: Side
    result: Result
    termination: str | None
    counts_for_record: bool
    plies: int
    date: str | None
    time_control: str | None
    imported_at: datetime
    source: Literal["import", "platform"]


class Page(BaseModel):
    items: list[Summary]
    next_cursor: UUID | None


class Detail(Summary):
    initial_fen: str
    positions: list[Position]
    effective_analysis_id: UUID | None = None


class Record(NamedTuple):
    headers: dict[str, str]
    side: Side
    created_at: datetime


def summary(game: Game, record: Record, plies: int) -> Summary:
    h = record.headers
    return Summary(
        id=game.id,
        source=game.source,
        event=h.get("Event", "?"),
        white=h.get("White", "?"),
        black=h.get("Black", "?"),
        result=game.result,
        termination=game.reason,
        side=record.side,
        counts_for_record=game.result != "*" and record.side != "study",
        plies=plies,
        date=h.get("Date"),
        time_control=game.time_control,
        imported_at=record.created_at,
    )


saved_at = func.coalesce(GameImport.created_at, Game.ended_at)
owner_side = func.coalesce(GameImport.side, GamePlayer.color)


def visible(owner: UUID):
    white, black = aliased(GamePlayer), aliased(GamePlayer)
    return (
        select(
            Game,
            GameImport.headers,
            owner_side,
            saved_at,
            white.name_in_record,
            black.name_in_record,
        )
        .outerjoin(GameImport, GameImport.game_id == Game.id)
        .outerjoin(GamePlayer, (GamePlayer.game_id == Game.id) & (GamePlayer.user_id == owner))
        .outerjoin(white, (white.game_id == Game.id) & (white.color == "white"))
        .outerjoin(black, (black.game_id == Game.id) & (black.color == "black"))
        .where(
            ((Game.source == "import") & (GameImport.owner_id == owner))
            | (
                (Game.source == "platform")
                & (Game.status == "finished")
                & (GamePlayer.user_id == owner)
            )
        )
    )


def record_for(game: Game, headers, side, created_at, white, black) -> Record:
    if game.source == "platform":
        minutes, increment = game.time_control.split("+")
        headers = {
            "White": white,
            "Black": black,
            "Event": "VantChess",
            "Site": "VantChess",
            "Date": game.played_at.strftime("%Y.%m.%d"),
            "TimeControl": f"{int(minutes) * 60}+{increment}",
        }
    return Record(headers, side, created_at)


def find(db: Database, owner: UUID, game_id: UUID) -> tuple[Game, Record]:
    row = db.execute(visible(owner).where(Game.id == game_id)).one_or_none()
    if not row:
        raise RequestError(404, "GAME_NOT_FOUND", "棋谱不存在或不可见")
    return row[0], record_for(*row)


@router.get("/games", summary="按保存时间倒序查看本人的棋谱")
def games(
    db: Database,
    user: CurrentUser,
    side: Side | None = None,
    result: Result | None = None,
    cursor: UUID | None = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    time_control: str | None = None,
    source: Literal["import", "platform"] | None = None,
    start: Annotated[date | None, Query(alias="from")] = None,
    end: Annotated[date | None, Query(alias="to")] = None,
) -> Page:
    plies = select(func.count()).where(Move.game_id == Game.id, Move.active).scalar_subquery()
    query = visible(user.id).add_columns(plies).order_by(saved_at.desc(), Game.id.desc())
    if side:
        query = query.where(owner_side == side)
    if result:
        query = query.where(Game.result == result)
    if source:
        query = query.where(Game.source == source)
    if time_control:
        query = query.where(Game.time_control == time_control)
    if start:
        query = query.where(cast(Game.played_at, Date) >= start)
    if end:
        query = query.where(cast(Game.played_at, Date) <= end)
    if cursor:
        _, last = find(db, user.id, cursor)
        query = query.where(tuple_(saved_at, Game.id) < (last.created_at, cursor))
    rows = db.execute(query.limit(limit + 1)).all()
    return Page(
        items=[summary(row[0], record_for(*row[:-1]), row[-1]) for row in rows[:limit]],
        next_cursor=rows[limit - 1][0].id if len(rows) > limit else None,
    )


def main_line(db: Database, game_id: UUID) -> list[Step]:
    moves = db.scalars(select(Move).where(Move.game_id == game_id, Move.active).order_by(Move.ply))
    return [Step.model_validate(move, from_attributes=True) for move in moves]


def positions(initial_fen: str, steps: list[Step]) -> list[Position]:
    # External records may continue past a claimable draw. Replay the actual
    # positions without applying the practice board's automatic adjudication.
    def node(ply: int, fen: str, step: Step | None = None) -> Position:
        board = chess.Board(fen)
        return Position(
            ply=ply,
            fen=fen,
            turn="white" if board.turn else "black",
            check=board.is_check(),
            uci=step.uci if step else None,
            san=step.san if step else None,
            legal_moves=[],
        )

    return [node(0, initial_fen)] + [node(i, s.fen_after, s) for i, s in enumerate(steps, 1)]


@router.get("/imports/{batch_id}/{number}", summary="临时回放当前会话预览中的一盘棋")
def temporary(request: Request, batch_id: UUID, number: int, db: Database) -> list[Position]:
    user = lookup(db, request.cookies.get(COOKIE))
    scores = read_batch(request, batch_id, user.id if user else None)
    if not 1 <= number <= len(scores) or scores[number - 1].error:
        raise RequestError(404, "SCORE_NOT_FOUND", "此盘没有可回放的主线")
    score = scores[number - 1]
    return positions(score.initial_fen, score.steps)


@router.get("/games/{game_id}", summary="查看棋谱和主线回放节点")
def detail(db: Database, user: CurrentUser, game_id: UUID) -> Detail:
    game, record = find(db, user.id, game_id)
    steps = main_line(db, game_id)
    return Detail(
        **summary(game, record, len(steps)).model_dump(),
        initial_fen=game.initial_fen,
        positions=positions(game.initial_fen, steps),
    )


@router.get(
    "/games/{game_id}/pgn",
    summary="导出标准主线 PGN",
    response_class=Response,
    responses={200: {"content": {"application/x-chess-pgn": {}}}},
)
def export_pgn(db: Database, user: CurrentUser, game_id: UUID) -> Response:
    game, record = find(db, user.id, game_id)
    pgn = chess.pgn.Game()
    # Export the seven standard tags plus known timing data. No private
    # ownership, comments, annotations or alternate variations are exported.
    for tag in (*pgn.headers, "TimeControl", "UTCDate", "UTCTime"):
        if tag in record.headers:
            value = record.headers[tag]
            pgn.headers[tag] = value.replace("\\", "\\\\").replace('"', '\\"')
    pgn.headers["Result"] = game.result
    if game.initial_fen != chess.STARTING_FEN:
        pgn.headers["SetUp"] = "1"
        pgn.headers["FEN"] = game.initial_fen
    node: chess.pgn.GameNode = pgn
    for step in main_line(db, game.id):
        node = node.add_main_variation(chess.Move.from_uci(step.uci))
    text = pgn.accept(chess.pgn.StringExporter(variations=False, comments=False))
    return Response(
        text + "\n\n",
        media_type="application/x-chess-pgn; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="VantChess-{game.id}.pgn"'},
    )
