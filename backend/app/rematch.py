"""An offer and its response are the two players' consent to a fresh game."""

from datetime import datetime, timedelta
from typing import Literal
from uuid import UUID

from pydantic import Field, StrictInt
from sqlalchemy.orm import Session

from app.accounts import Input, digest
from app.models import Game, Rematch, Room
from app.rooms import Options, new_room, opposite, start_game


class OfferState(Input):
    revision: StrictInt = Field(ge=0)


class RematchCommand(Input):
    type: Literal["rematch.offer", "rematch.accept", "rematch.cancel", "rematch.decline"]
    id: UUID
    expected_version: StrictInt = Field(ge=0)
    data: OfferState


def describe(offer: Rematch | None) -> dict:
    if not offer:
        return {"revision": 0, "status": "idle"}
    return {
        "revision": offer.revision,
        "status": offer.status,
        "offered_by": offer.offered_by,
        "next_game_id": str(offer.next_game_id) if offer.next_game_id else None,
    }


def update(
    db: Session,
    game: Game,
    offer: Rematch | None,
    color: str,
    command: RematchCommand,
    now: datetime,
) -> Rematch | None:
    # The caller holds the old game's row lock. A stale action (including a
    # retransmission) only reads the current offer, never a later invitation.
    if command.data.revision != (offer.revision if offer else 0):
        return offer
    if command.type == "rematch.offer":
        if offer and offer.status in ("pending", "accepted"):
            return offer
        if not offer:
            offer = Rematch(game_id=game.id, revision=0)
            db.add(offer)
        offer.status = "pending"
        offer.offered_by = color
        offer.expires_at = now + timedelta(seconds=60)
    elif not offer or offer.status != "pending":
        return offer
    elif command.type == "rematch.cancel":
        if offer.offered_by != color:
            return offer
        offer.status = "cancelled"
    elif offer.offered_by == color:
        return offer
    elif command.type == "rematch.decline":
        offer.status = "declined"
    else:
        previous = db.get(Room, game.room_id)
        options = Options(color=opposite(previous.host_color), time_control=previous.time_control)
        room = new_room(db, previous.host_id, options, digest(f"rematch:{game.id}"))
        room.guest_id = previous.guest_id
        offer.next_game_id = start_game(db, room, now).id
        offer.status = "accepted"
    offer.revision += 1
    return offer
