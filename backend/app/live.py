"""Server-authoritative moves and clocks. Only committed states leave this module."""

from collections import Counter
from datetime import datetime
from typing import Literal
from uuid import UUID

import chess
from pydantic import Field, StrictInt, TypeAdapter, ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import presence, rematch
from app.accounts import Input, lookup
from app.adjudication import (
    Action,
    Claim,
    Command,
    Response,
    adjudicate,
    clocks,
    decline_by_move,
    expire,
    finish,
)
from app.board import position
from app.models import Game, GameAction, GamePlayer, Move, Rematch, Room
from app.rematch import RematchCommand


class Coordinate(Input):
    uci: str = Field(min_length=4, max_length=5)


class Play(Command):
    type: Literal["move"]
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


commands = TypeAdapter(Play | Action | Response | Claim | Sync | Ping | RematchCommand)


def previous_reply(db: Session, game: Game, color: str, command: Command) -> str | None:
    # Also check inactive moves, since undo never releases a message ID.
    action = db.get(GameAction, (game.id, command.id))
    if action:
        same = (action.kind, action.color, action.expected_version, action.payload) == (
            command.type,
            color,
            command.expected_version,
            command.data.model_dump(mode="json"),
        )
        return "snapshot" if same else "ID_CONFLICT"
    previous = db.scalar(select(Move).where(Move.game_id == game.id, Move.message_id == command.id))
    if previous:
        mover = "white" if previous.ply % 2 else "black"
        same = isinstance(command, Play) and (mover, previous.uci, previous.expected_version) == (
            color,
            command.data.uci,
            command.expected_version,
        )
        return "snapshot" if same else "ID_CONFLICT"
    if game.status != "playing":
        return "GAME_ENDED"
    if command.expected_version != game.version:
        return "STALE_VERSION"
    return None


def play(
    db: Session, game: Game, seats: dict[str, GamePlayer], color: str, command: Play, now: datetime
) -> str:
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
    decline_by_move(game, seats, color, now)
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
        "draw": game.draw_offer,
        "takeback": {
            **game.takeback_offer,
            "withdraw": moves[game.takeback_offer["target_ply"] :],
        }
        if game.takeback_offer
        else None,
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


def update_kind(db: Session, game: Game, last: int) -> str:
    """Infer a peer event from committed receipts. Coalesced updates need a full sync."""
    if last < 0:
        return "snapshot"
    if game.version != last + 1:
        return "snapshot" if game.status == "playing" else "game.ended"
    action = db.scalar(
        select(GameAction.kind).where(
            GameAction.game_id == game.id, GameAction.expected_version == last
        )
    )
    if game.reason == "timeout" or (action and game.status != "playing"):
        return "game.ended"
    if action == "takeback.accept":
        return "snapshot"
    return action.split(".")[0] + ".changed" if action else "move.accepted"


def process(
    state,
    game_id: UUID,
    token: str | None,
    text: str | None,
    last: int,
    last_offer: int,
    connection: presence.Connection,
):
    """None text denotes handshake, peer wake-up or periodic session check."""
    command = None
    if text is not None:
        try:
            command = commands.validate_json(text)
        except ValidationError:
            pass
    with Session(state.db) as db, db.begin():
        user = lookup(db, token, lock=isinstance(command, (Command, RematchCommand)))
        if not user:
            raise Denied(4401)
        game = db.get(Game, game_id, with_for_update=True)
        if not game or game.source != "platform":
            raise Denied(4403)
        players = list(db.scalars(select(GamePlayer).where(GamePlayer.game_id == game_id)))
        seats = {p.color: p for p in players}
        color = next((p.color for p in players if p.user_id == user.id), None)
        if not color:
            raise Denied(4403)
        now = state.now()
        original = game.version
        expire(game, now)
        presence_changed = False
        allowed = False
        if game.status == "playing":
            connection.color = color
            connection.connected.add(connection)
            presence_changed = presence.reconcile(connection, players, now)
            allowed = presence.takeback_allowed(db, players)
        offer = db.get(Rematch, game_id) if game.status == "finished" else None
        revision = offer.revision if offer else 0
        if offer and offer.status == "pending" and now >= offer.expires_at:
            offer.status = "expired"
            offer.revision += 1
        kind = "snapshot"
        if isinstance(command, Command):
            previous = previous_reply(db, game, color, command)
            if previous:
                kind = previous
            elif command.type == "leave":
                connection.leaving = True
                kind = "leaving"
            else:
                if isinstance(command, Play):
                    kind = play(db, game, seats, color, command, now)
                else:
                    kind = adjudicate(db, game, seats, color, command, now, allowed)
                    if not kind.isupper():
                        db.add(
                            GameAction(
                                game_id=game.id,
                                message_id=command.id,
                                color=color,
                                expected_version=command.expected_version,
                                kind=command.type,
                                payload=command.data.model_dump(mode="json"),
                            )
                        )
                if not kind.isupper():
                    game.version += 1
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
        elif text is None:
            if last != game.version:
                kind = update_kind(db, game, last)
            elif offer and last_offer != offer.revision:
                kind = "rematch.changed"
            elif game.status == "playing" and connection.sent != presence.describe(
                game, players, allowed
            ):
                kind = "presence.changed"
            else:
                return None, presence_changed
        event = {"version": game.version, "server_ms": presence.milliseconds(now)}
        if command and command.id:
            event["reply_to"] = str(command.id)
        if kind == "pong":
            data = {**command.data.model_dump(), **clocks(game, now)}
            if game.status == "playing" and connection.sent.get("takeback_allowed") != allowed:
                data["takeback_allowed"] = allowed
                connection.sent["takeback_allowed"] = allowed
        elif kind in ("rematch.changed", "leaving"):
            data = {}
        elif kind.isupper():
            data = {"code": kind, "sync_required": kind == "STALE_VERSION" or last != game.version}
            if kind == "STALE_VERSION":
                data["current"] = snapshot(db, game, players, color, now)
            kind = "error"
        else:
            data = snapshot(db, game, players, color, now)
            if game.status == "playing":
                connection.sent = presence.describe(game, players, allowed)
                data.update(connection.sent)
        if game.status == "finished":
            data["rematch"] = rematch.describe(offer)
        changed = (
            presence_changed
            or game.version != original
            or bool(offer and offer.revision != revision)
        )
        return {**event, "type": kind, "data": data}, changed
