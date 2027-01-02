"""Rules applied under a locked game row, with one server time per transaction."""

from datetime import datetime, timedelta
from typing import Literal
from uuid import UUID, uuid4

import chess
from pydantic import Field, StrictInt
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.accounts import Input
from app.models import Game, GamePlayer, Move
from app.presence import claim_at, milliseconds
from app.rooms import opposite


class Command(Input):
    id: UUID
    expected_version: StrictInt = Field(ge=0)


class Action(Command):
    type: Literal["abort", "resign", "leave", "draw.offer", "takeback.offer"]
    data: Input


class OfferRef(Input):
    offer_id: UUID


class Response(Command):
    type: Literal[
        "draw.accept",
        "draw.decline",
        "draw.cancel",
        "takeback.accept",
        "takeback.decline",
        "takeback.cancel",
    ]
    data: OfferRef


class Choice(Input):
    result: Literal["win", "draw"]
    offline_since_ms: StrictInt | None = None


class Claim(Command):
    type: Literal["disconnect.claim"]
    data: Choice


def clocks(game: Game, now: datetime) -> dict[str, int]:
    remaining = {"white_ms": game.white_ms, "black_ms": game.black_ms}
    if game.running_since:
        key = "white_ms" if game.current_fen.split()[1] == "w" else "black_ms"
        elapsed = (now - game.running_since) // timedelta(milliseconds=1)
        remaining[key] = max(0, remaining[key] - max(0, elapsed))
    return remaining


def finish(game: Game, result: str, reason: str, now: datetime):
    remaining = clocks(game, now)
    game.white_ms, game.black_ms = remaining["white_ms"], remaining["black_ms"]
    game.result = result
    game.reason = reason
    game.ended_at = now
    game.status = "aborted" if reason == "abort" else "finished"
    game.running_since = None
    game.takeback_offer = game.draw_offer = None


def win(color: str) -> str:
    return "1-0" if color == "white" else "0-1"


def default_result(board: chess.Board) -> str:
    # The side to move ran out of time or was claimed absent.
    if board.has_insufficient_material(not board.turn):
        return "1/2-1/2"
    return "0-1" if board.turn else "1-0"


def expire(game: Game, now: datetime) -> bool:
    if game.status != "playing" or min(clocks(game, now).values()) > 0:
        return False
    board = chess.Board(game.current_fen)
    budget = game.white_ms if board.turn else game.black_ms
    finish(
        game, default_result(board), "timeout", game.running_since + timedelta(milliseconds=budget)
    )
    game.version += 1
    return True


def refuse(game: Game, seats: dict[str, GamePlayer], now: datetime):
    player = seats[game.takeback_offer["offered_by"]]
    player.takeback_refusals = min(10, player.takeback_refusals + 1)
    player.retry_at = now + timedelta(seconds=10 * player.takeback_refusals**2)
    game.takeback_offer = None


def decline_by_move(game: Game, seats: dict[str, GamePlayer], mover: str, now: datetime):
    if game.takeback_offer and game.takeback_offer["offered_by"] != mover:
        refuse(game, seats, now)
    if game.draw_offer and game.draw_offer["offered_by"] != mover:
        game.draw_offer = None


def rewind(game: Game, seats: dict[str, GamePlayer], line: list[Move], now: datetime):
    target = game.takeback_offer["target_ply"]
    before = line[target].clock_before
    for move in line[target:]:
        move.active = False
    game.current_fen = line[target - 1].fen_after if target else game.initial_fen
    game.white_ms, game.black_ms = before["white_ms"], before["black_ms"]
    game.running_since = now
    game.takeback_offer = game.draw_offer = None
    for player in seats.values():
        player.takeback_refusals = 0
        player.retry_at = None


def adjudicate(
    db: Session,
    game: Game,
    seats: dict[str, GamePlayer],
    color: str,
    command: Action | Response | Claim,
    now: datetime,
    allowed: bool,
) -> str:
    line = list(
        db.scalars(select(Move).where(Move.game_id == game.id, Move.active).order_by(Move.ply))
    )
    both_moved = len(line) >= 2
    if command.type == "abort":
        if both_moved:
            return "ABORT_UNAVAILABLE"
        finish(game, "*", "abort", now)
        return "game.ended"
    if isinstance(command, Claim):
        opponent = seats[opposite(color)]
        deadline = claim_at(game, opponent)
        board = chess.Board(game.current_fen)
        if (
            not both_moved
            or board.turn == (color == "white")
            or not deadline
            or now < deadline
            or command.data.offline_since_ms not in (None, milliseconds(opponent.offline_since))
            or seats[color].offline_since is not None
        ):
            return "CLAIM_UNAVAILABLE"
        result = default_result(board) if command.data.result == "win" else "1/2-1/2"
        finish(game, result, "disconnect", now)
        return "game.ended"
    if not both_moved:
        return "OPENING_INCOMPLETE"
    if command.type == "resign":
        finish(game, win(opposite(color)), "resign", now)
        return "game.ended"

    takeback = command.type.startswith("takeback.")
    offer = game.takeback_offer if takeback else game.draw_offer
    if isinstance(command, Response):
        if not offer or str(command.data.offer_id) != offer["offer_id"]:
            return "OFFER_EXPIRED"
        if command.type.endswith(".cancel") != (offer["offered_by"] == color):
            return "NOT_AUTHORIZED"
        if command.type == "draw.accept":
            finish(game, "1/2-1/2", "agreement", now)
            return "game.ended"
        if command.type == "takeback.accept":
            if not allowed:
                return "TAKEBACK_DISABLED"
            rewind(game, seats, line, now)
            return "snapshot"
        if takeback:
            refuse(game, seats, now)
        else:
            game.draw_offer = None
    else:
        if offer:
            return "OFFER_PENDING"
        new = {"offer_id": str(uuid4()), "offered_by": color}
        if takeback:
            if not allowed:
                return "TAKEBACK_DISABLED"
            if seats[color].retry_at and now < seats[color].retry_at:
                return "TAKEBACK_COOLDOWN"
            own_turn = chess.Board(game.current_fen).turn == (color == "white")
            game.takeback_offer = {**new, "target_ply": len(line) - (2 if own_turn else 1)}
        else:
            game.draw_offer = new
    return "takeback.changed" if takeback else "draw.changed"
