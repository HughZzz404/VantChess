"""One API process. Change online membership under the same row lock as claims."""

from dataclasses import dataclass, field
from datetime import datetime, timedelta
from uuid import UUID

import chess
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Game, GamePlayer, UserPreferences


@dataclass(eq=False)
class Connection:
    # Shared by the sockets of one game. Only authenticated sockets enter this set.
    connected: set["Connection"]
    color: str | None = None
    sent: dict = field(default_factory=dict)
    leaving: bool = False


def reconcile(connection: Connection, players: list[GamePlayer], now: datetime) -> bool:
    changed = False
    online = {peer.color for peer in connection.connected}
    for player in players:
        if player.color in online:
            if player.offline_since:
                changed = True
                player.offline_since = None
                player.left_explicitly = False
        elif player.offline_since is None:
            changed = True
            player.offline_since = now
            player.left_explicitly = connection.leaving and connection.color == player.color
    return changed


def disconnect(state, game_id: UUID, connection: Connection) -> bool:
    if connection.color is None:
        return False
    try:
        with Session(state.db) as db, db.begin():
            game = db.get(Game, game_id, with_for_update=True)
            connection.connected.discard(connection)
            if not game or game.status != "playing":
                return False
            players = list(db.scalars(select(GamePlayer).where(GamePlayer.game_id == game_id)))
            return reconcile(connection, players, state.now())
    finally:
        # Never keep a phantom seat during a database outage.
        connection.connected.discard(connection)


def material(board: chess.Board, side: chess.Color) -> int:
    return sum(
        len(board.pieces(piece, side)) * points
        for piece, points in [
            (chess.PAWN, 1),
            (chess.KNIGHT, 3),
            (chess.BISHOP, 3),
            (chess.ROOK, 5),
            (chess.QUEEN, 9),
        ]
    )


def claim_at(game: Game, player: GamePlayer) -> datetime | None:
    if player.offline_since is None:
        return None
    if player.left_explicitly:
        seconds = 10
    else:
        board = chess.Board(game.current_fen)
        side = player.color == "white"
        seconds = 60 if game.time_control in ("3+0", "5+0") else 120
        if material(board, not side) - material(board, side) >= 4:
            seconds //= 2
    return player.offline_since + timedelta(seconds=seconds)


def takeback_allowed(db: Session, players: list[GamePlayer]) -> bool:
    return not db.scalar(
        select(UserPreferences.id).where(
            UserPreferences.user_id.in_([p.user_id for p in players]),
            ~UserPreferences.allow_takeback,
        )
    )


def milliseconds(value: datetime | None) -> int | None:
    return int(value.timestamp() * 1000) if value else None


def describe(game: Game, players: list[GamePlayer], allowed: bool) -> dict:
    return {
        "takeback_allowed": allowed,
        "presence": {
            p.color: {
                "online": p.offline_since is None,
                "offline_since_ms": milliseconds(p.offline_since),
                "claim_at_ms": milliseconds(claim_at(game, p)),
                "retry_at_ms": milliseconds(p.retry_at),
            }
            for p in players
        },
    }
