"""Server-authoritative moves and clocks. Only committed states leave this module."""

from collections import Counter
from datetime import datetime, timedelta
from typing import Literal
from uuid import UUID

import chess
from pydantic import Field, StrictInt, TypeAdapter, ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import rematch
from app.accounts import Input, lookup
from app.board import position
from app.models import Game, GamePlayer, Move, Rematch, Room
from app.rematch import RematchCommand


class Coordinate(Input):
    uci: str = Field(min_length=4, max_length=5)


class Play(Input):
    type: Literal["move"]
    id: UUID
    expected_version: StrictInt = Field(ge=0)
    data: Coordinate


class Since(Input):
    last_version: StrictInt | None = None


class Sync(Input):
    type: Literal["sync"]
    id: UUID | None = None
    data: Since = Field(default_factory=Since)


class PingData(Input):
    client_ms: StrictInt


class Ping(Input):
    type: Literal["ping"]
    id: UUID | None = None
    data: PingData


commands = TypeAdapter(Play | Sync | Ping | RematchCommand)


def clocks(game: Game, now: datetime) -> dict[str, int]:
    remaining = {"white_ms": game.white_ms, "black_ms": game.black_ms}
    if game.running_since:
        key = "white_ms" if game.current_fen.split()[1] == "w" else "black_ms"
        elapsed = (now - game.running_since) // timedelta(milliseconds=1)
        remaining[key] = max(0, remaining[key] - max(0, elapsed))
    return remaining


def finish(game: Game, result: str, reason: str, now: datetime):
    game.result = result
    game.reason = reason
    game.ended_at = now
    game.status = "finished"
    game.running_since = None


def expire(game: Game, now: datetime) -> bool:
    if game.status != "playing":
        return False
    times = clocks(game, now)
    if min(times.values()) > 0:
        return False
    board = chess.Board(game.current_fen)
    result = "0-1" if board.turn else "1-0"
    if board.has_insufficient_material(not board.turn):
        result = "1/2-1/2"
    budget = game.white_ms if board.turn else game.black_ms
    finish(game, result, "timeout", game.running_since + timedelta(milliseconds=budget))
    game.white_ms, game.black_ms = times["white_ms"], times["black_ms"]
    game.version += 1
    return True


def play(db: Session, game: Game, color: str, command: Play, now: datetime) -> str:
    # Hold the game row lock from receipt lookup through version and clock update.
    previous = db.scalar(select(Move).where(Move.game_id == game.id, Move.message_id == command.id))
    if previous:
        mover = "white" if previous.ply % 2 else "black"
        if (mover, previous.uci, previous.expected_version) == (
            color,
            command.data.uci,
            command.expected_version,
        ):
            return "snapshot"
        return "ID_CONFLICT"
    if game.status != "playing":
        return "GAME_ENDED"
    if command.expected_version != game.version:
        return "STALE_VERSION"
    board = chess.Board(game.current_fen)
    if board.turn != (color == "white"):
        return "NOT_YOUR_TURN"
    uci = command.data.uci
    if uci not in (move.uci() for move in board.legal_moves):
        return "ILLEGAL_MOVE"

    # Normalize uncapturable en passant targets for repetition, retaining them in FEN.
    fens = db.scalars(select(Move.fen_after).where(Move.game_id == game.id, Move.active)).all()
    seen = Counter(chess.Board(fen).fen().rsplit(" ", 2)[0] for fen in [game.initial_fen, *fens])
    san = board.san_and_push(chess.Move.from_uci(uci))
    node = position(board, seen, uci, san)
    before = clocks(game, now)
    after = before.copy()
    after[color + "_ms"] += db.get(Room, game.room_id).increment_sec * 1000
    db.add(
        Move(
            game_id=game.id,
            ply=len(fens) + 1,
            uci=uci,
            san=san,
            fen_after=node.fen,
            clock_before=before,
            clock_after=after,
            message_id=command.id,
            expected_version=command.expected_version,
        )
    )
    game.white_ms, game.black_ms = after["white_ms"], after["black_ms"]
    game.running_since = now
    game.current_fen = node.fen
    game.version += 1
    if node.termination:
        finish(game, node.result, node.termination, now)
    return "move.accepted"


def snapshot(db: Session, game: Game, players: list[GamePlayer], color: str, now: datetime) -> dict:
    board = chess.Board(game.current_fen)
    line = db.execute(
        select(Move.uci, Move.san).where(Move.game_id == game.id, Move.active).order_by(Move.ply)
    )
    moves = [{"uci": m.uci, "san": m.san} for m in line]
    return {
        "game_id": str(game.id),
        "color": color,
        "players": {p.color: p.name_in_record for p in players},
        "time_control": game.time_control,
        "initial_fen": game.initial_fen,
        "fen": game.current_fen,
        "moves": moves,
        "ply": len(moves),
        **(moves[-1] if moves else {"uci": None, "san": None}),
        "turn": "white" if board.turn else "black",
        "check": board.is_check(),
        "legal_moves": [m.uci() for m in board.legal_moves] if game.status == "playing" else [],
        "status": game.status,
        "result": game.result,
        "termination": game.reason,
        "running_since_ms": int(game.running_since.timestamp() * 1000)
        if game.running_since
        else None,
        **clocks(game, now),
    }


class Denied(Exception):
    pass


def process(state, game_id: UUID, token: str | None, text: str | None, last: int, last_offer: int):
    """None text denotes handshake, peer wake-up or periodic session check."""
    command = None
    if text is not None:
        try:
            command = commands.validate_json(text)
        except ValidationError:
            pass
    with Session(state.db) as db, db.begin():
        user = lookup(db, token, lock=isinstance(command, (Play, RematchCommand)))
        if not user:
            raise Denied(4401)
        players = list(db.scalars(select(GamePlayer).where(GamePlayer.game_id == game_id)))
        color = next((p.color for p in players if p.user_id == user.id), None)
        if not color:
            raise Denied(4403)
        game = db.get(Game, game_id, with_for_update=True)
        if game.source != "platform":
            raise Denied(4403)
        now = state.now()
        original = game.version
        expire(game, now)
        offer = db.get(Rematch, game_id) if game.status == "finished" else None
        revision = offer.revision if offer else 0
        if offer and offer.status == "pending" and now >= offer.expires_at:
            offer.status = "expired"
            offer.revision += 1
        kind = "snapshot"
        if isinstance(command, Play):
            kind = play(db, game, color, command, now)
        elif isinstance(command, RematchCommand):
            if game.status != "finished":
                kind = "GAME_NOT_FINISHED"
            elif game.version != command.expected_version:
                kind = "STALE_VERSION"
            else:
                offer = rematch.update(db, game, offer, color, command, now)
                kind = "rematch.changed"
        elif isinstance(command, Ping):
            kind = "pong"
        elif text is not None and command is None:
            kind = "INVALID_MESSAGE"
        elif text is None and last >= 0:
            if last == game.version:
                if not offer or last_offer == offer.revision:
                    return None, False
                kind = "rematch.changed"
            elif game.reason == "timeout" or (
                game.status == "finished" and game.version > last + 1
            ):
                kind = "game.ended"
            elif game.version == last + 1:
                kind = "move.accepted"
        event = {"version": game.version, "server_ms": int(now.timestamp() * 1000)}
        if command and command.id:
            event["reply_to"] = str(command.id)
        if kind == "pong":
            data = {**command.data.model_dump(), **clocks(game, now)}
        elif kind == "rematch.changed":
            data = {}
        elif kind.isupper():
            data = {"code": kind, "sync_required": kind == "STALE_VERSION" or last != game.version}
            kind = "error"
        else:
            data = snapshot(db, game, players, color, now)
        if game.status == "finished":
            data["rematch"] = rematch.describe(offer)
        changed = game.version != original or bool(offer and offer.revision != revision)
        return {**event, "type": kind, "data": data}, changed
