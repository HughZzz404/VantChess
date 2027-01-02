from datetime import datetime
from uuid import UUID

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


class Record:
    id: Mapped[UUID] = mapped_column(primary_key=True, server_default=sa.func.gen_random_uuid())
    created_at: Mapped[datetime] = mapped_column(
        sa.DateTime(timezone=True), server_default=sa.func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        sa.DateTime(timezone=True), server_default=sa.func.now(), onupdate=sa.func.now()
    )


class User(Record, Base):
    __tablename__ = "users"

    username: Mapped[str] = mapped_column(sa.Text)
    display_name: Mapped[str] = mapped_column(sa.Text)
    password_hash: Mapped[str] = mapped_column(sa.Text)
    registration_digest: Mapped[bytes | None] = mapped_column(unique=True)
    role: Mapped[str] = mapped_column(sa.Text, server_default="user")
    status: Mapped[str] = mapped_column(sa.Text, server_default="active")
    last_login_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))

    __table_args__ = (
        sa.Index(
            "uq_users_username_normalized", sa.func.lower(sa.func.btrim(username)), unique=True
        ),
        sa.CheckConstraint("btrim(username) <> ''", name="ck_users_username_nonempty"),
        sa.CheckConstraint("role IN ('user', 'admin')", name="ck_users_role"),
        sa.CheckConstraint("status IN ('active', 'disabled')", name="ck_users_status"),
    )


class UserPreferences(Record, Base):
    __tablename__ = "user_preferences"

    user_id: Mapped[UUID] = mapped_column(sa.ForeignKey("users.id"), unique=True)
    allow_takeback: Mapped[bool] = mapped_column(server_default=sa.true())
    theme: Mapped[str] = mapped_column(sa.Text, server_default="dark")
    board_flipped: Mapped[bool] = mapped_column(server_default=sa.false())

    __table_args__ = (
        sa.CheckConstraint("theme IN ('dark', 'light')", name="ck_user_preferences_theme"),
    )


class LoginSession(Base):
    __tablename__ = "login_sessions"

    id: Mapped[UUID] = mapped_column(primary_key=True, server_default=sa.func.gen_random_uuid())
    created_at: Mapped[datetime] = mapped_column(
        sa.DateTime(timezone=True), server_default=sa.func.now()
    )
    token_digest: Mapped[bytes] = mapped_column(unique=True)
    user_id: Mapped[UUID] = mapped_column(sa.ForeignKey("users.id", ondelete="CASCADE"), index=True)
    expires_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True), index=True)


class Room(Record, Base):
    __tablename__ = "rooms"
    host_id: Mapped[UUID] = mapped_column(sa.ForeignKey("users.id"))
    guest_id: Mapped[UUID | None] = mapped_column(sa.ForeignKey("users.id"))
    key_digest: Mapped[bytes] = mapped_column(unique=True)
    code: Mapped[str] = mapped_column(sa.Text, unique=True)
    invite_digest: Mapped[bytes] = mapped_column(unique=True)
    host_color: Mapped[str] = mapped_column(sa.Text)
    initial_sec: Mapped[int]
    increment_sec: Mapped[int]
    host_ready: Mapped[bool] = mapped_column(server_default=sa.false())
    guest_ready: Mapped[bool] = mapped_column(server_default=sa.false())
    state: Mapped[str] = mapped_column(sa.Text, server_default="waiting")

    __table_args__ = (
        sa.CheckConstraint("host_id <> guest_id", name="ck_rooms_players"),
        sa.CheckConstraint("host_color IN ('white','black')", name="ck_rooms_color"),
        sa.CheckConstraint("state IN ('waiting','started','closed')", name="ck_rooms_state"),
        sa.CheckConstraint(
            "(initial_sec, increment_sec) IN ((180,0),(300,0),(600,0),(600,5),(900,10))",
            name="ck_rooms_clock",
        ),
    )

    @property
    def time_control(self) -> str:
        return f"{self.initial_sec // 60}+{self.increment_sec}"


class Game(Record, Base):
    __tablename__ = "games"
    room_id: Mapped[UUID | None] = mapped_column(sa.ForeignKey("rooms.id"), unique=True)
    version: Mapped[int] = mapped_column(sa.BigInteger, server_default="0")
    white_ms: Mapped[int | None] = mapped_column(sa.BigInteger)
    black_ms: Mapped[int | None] = mapped_column(sa.BigInteger)
    running_since: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    ended_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    reason: Mapped[str | None] = mapped_column(sa.Text)
    takeback_offer: Mapped[dict | None] = mapped_column(JSONB(none_as_null=True))
    draw_offer: Mapped[dict | None] = mapped_column(JSONB(none_as_null=True))
    source: Mapped[str] = mapped_column(sa.Text)
    initial_fen: Mapped[str] = mapped_column(sa.Text)
    current_fen: Mapped[str] = mapped_column(sa.Text)
    status: Mapped[str] = mapped_column(sa.Text)
    result: Mapped[str] = mapped_column(sa.Text)
    time_control: Mapped[str | None] = mapped_column(sa.Text)
    played_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))

    __table_args__ = (
        sa.Index("ix_games_source_status", "source", "status"),
        sa.CheckConstraint("result IN ('1-0','0-1','1/2-1/2','*')", name="ck_games_result"),
    )


class Rematch(Base):
    """One invitation at a time per finished game, independent of its final version."""

    __tablename__ = "rematches"
    game_id: Mapped[UUID] = mapped_column(sa.ForeignKey("games.id"), primary_key=True)
    revision: Mapped[int]
    offered_by: Mapped[str] = mapped_column(sa.Text)
    status: Mapped[str] = mapped_column(sa.Text)
    expires_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    next_game_id: Mapped[UUID | None] = mapped_column(sa.ForeignKey("games.id"), unique=True)

    __table_args__ = (
        sa.CheckConstraint("offered_by IN ('white','black')", name="ck_rematches_side"),
        sa.CheckConstraint(
            "status IN ('pending','accepted','declined','cancelled','expired')",
            name="ck_rematches_status",
        ),
        sa.CheckConstraint(
            "(status = 'accepted') = (next_game_id IS NOT NULL)", name="ck_rematches_next"
        ),
    )


class GamePlayer(Record, Base):
    __tablename__ = "game_players"
    game_id: Mapped[UUID] = mapped_column(sa.ForeignKey("games.id"))
    color: Mapped[str] = mapped_column(sa.Text)
    user_id: Mapped[UUID | None] = mapped_column(sa.ForeignKey("users.id"))
    name_in_record: Mapped[str | None] = mapped_column(sa.Text)
    offline_since: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    left_explicitly: Mapped[bool] = mapped_column(server_default=sa.false())
    takeback_refusals: Mapped[int] = mapped_column(server_default="0")
    retry_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))

    __table_args__ = (
        sa.UniqueConstraint("game_id", "color"),
        sa.UniqueConstraint("user_id", "game_id"),
        sa.CheckConstraint("color IN ('white','black')", name="ck_game_players_color"),
        sa.CheckConstraint("takeback_refusals BETWEEN 0 AND 10", name="ck_takeback_refusals"),
    )


class GameAction(Base):
    """Successful non-move commands, retained even after an offer disappears."""

    __tablename__ = "game_actions"
    game_id: Mapped[UUID] = mapped_column(sa.ForeignKey("games.id"), primary_key=True)
    message_id: Mapped[UUID] = mapped_column(primary_key=True)
    color: Mapped[str] = mapped_column(sa.Text)
    expected_version: Mapped[int] = mapped_column(sa.BigInteger)
    kind: Mapped[str] = mapped_column(sa.Text)
    payload: Mapped[dict] = mapped_column(JSONB)

    __table_args__ = (sa.UniqueConstraint("game_id", "expected_version"),)


class Move(Record, Base):
    __tablename__ = "moves"
    game_id: Mapped[UUID] = mapped_column(sa.ForeignKey("games.id"))
    ply: Mapped[int]
    uci: Mapped[str] = mapped_column(sa.Text)
    san: Mapped[str] = mapped_column(sa.Text)
    fen_after: Mapped[str] = mapped_column(sa.Text)
    active: Mapped[bool] = mapped_column(server_default=sa.true())
    clock_before: Mapped[dict | None] = mapped_column(JSONB)
    clock_after: Mapped[dict | None] = mapped_column(JSONB)
    message_id: Mapped[UUID | None]
    expected_version: Mapped[int | None] = mapped_column(sa.BigInteger)

    __table_args__ = (
        sa.Index(
            "uq_moves_active", "game_id", "ply", unique=True, postgresql_where=sa.text("active")
        ),
        sa.CheckConstraint("ply > 0", name="ck_moves_ply"),
        sa.UniqueConstraint("game_id", "message_id"),
    )


class GameImport(Record, Base):
    __tablename__ = "game_imports"
    owner_id: Mapped[UUID] = mapped_column(sa.ForeignKey("users.id"))
    game_id: Mapped[UUID] = mapped_column(sa.ForeignKey("games.id"), unique=True)
    raw_pgn: Mapped[str] = mapped_column(sa.Text, deferred=True)
    headers: Mapped[dict[str, str]] = mapped_column(JSONB)
    side: Mapped[str] = mapped_column(sa.Text)
    fingerprint: Mapped[str] = mapped_column(sa.Text)
    batch_id: Mapped[UUID]

    __table_args__ = (
        sa.UniqueConstraint("owner_id", "fingerprint"),
        sa.Index("ix_game_imports_owner_recent", "owner_id", "created_at", "id"),
        sa.CheckConstraint("side IN ('white','black','study')", name="ck_game_imports_side"),
    )


class ImportReceipt(Record, Base):
    __tablename__ = "import_receipts"
    owner_id: Mapped[UUID] = mapped_column(sa.ForeignKey("users.id"))
    key_digest: Mapped[bytes]
    request_digest: Mapped[bytes]
    response: Mapped[dict] = mapped_column(JSONB)

    __table_args__ = (sa.UniqueConstraint("owner_id", "key_digest"),)
