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


class Game(Record, Base):
    __tablename__ = "games"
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


class GamePlayer(Record, Base):
    __tablename__ = "game_players"
    game_id: Mapped[UUID] = mapped_column(sa.ForeignKey("games.id"))
    color: Mapped[str] = mapped_column(sa.Text)
    user_id: Mapped[UUID | None] = mapped_column(sa.ForeignKey("users.id"))
    name_in_record: Mapped[str | None] = mapped_column(sa.Text)

    __table_args__ = (
        sa.UniqueConstraint("game_id", "color"),
        sa.UniqueConstraint("user_id", "game_id"),
        sa.CheckConstraint("color IN ('white','black')", name="ck_game_players_color"),
    )


class Move(Record, Base):
    __tablename__ = "moves"
    game_id: Mapped[UUID] = mapped_column(sa.ForeignKey("games.id"))
    ply: Mapped[int]
    uci: Mapped[str] = mapped_column(sa.Text)
    san: Mapped[str] = mapped_column(sa.Text)
    fen_after: Mapped[str] = mapped_column(sa.Text)
    active: Mapped[bool] = mapped_column(server_default=sa.true())

    __table_args__ = (
        sa.Index(
            "uq_moves_active", "game_id", "ply", unique=True, postgresql_where=sa.text("active")
        ),
        sa.CheckConstraint("ply > 0", name="ck_moves_ply"),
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
