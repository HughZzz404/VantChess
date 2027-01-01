"""Invitation rooms, live clocks and move receipts."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0004_play"
down_revision = "0003_imports"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "rooms",
        sa.Column("id", sa.Uuid(), server_default=sa.text("gen_random_uuid()"), primary_key=True),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column("host_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("guest_id", sa.Uuid(), sa.ForeignKey("users.id")),
        sa.Column("code", sa.Text(), unique=True, nullable=False),
        sa.Column("key_digest", sa.LargeBinary(), unique=True, nullable=False),
        sa.Column("invite_digest", sa.LargeBinary(), unique=True, nullable=False),
        sa.Column("host_color", sa.Text(), nullable=False),
        sa.Column("initial_sec", sa.Integer(), nullable=False),
        sa.Column("increment_sec", sa.Integer(), nullable=False),
        sa.Column("host_ready", sa.Boolean(), server_default=sa.false(), nullable=False),
        sa.Column("guest_ready", sa.Boolean(), server_default=sa.false(), nullable=False),
        sa.Column("state", sa.Text(), server_default="waiting", nullable=False),
        sa.CheckConstraint("host_id <> guest_id", name="ck_rooms_players"),
        sa.CheckConstraint("host_color IN ('white','black')", name="ck_rooms_color"),
        sa.CheckConstraint("state IN ('waiting','started','closed')", name="ck_rooms_state"),
        sa.CheckConstraint(
            "(initial_sec, increment_sec) IN ((180,0),(300,0),(600,0),(600,5),(900,10))",
            name="ck_rooms_clock",
        ),
    )
    op.add_column("games", sa.Column("room_id", sa.Uuid(), sa.ForeignKey("rooms.id")))
    op.create_unique_constraint("uq_games_room", "games", ["room_id"])
    op.add_column(
        "games", sa.Column("version", sa.BigInteger(), nullable=False, server_default="0")
    )
    for name in ("white_ms", "black_ms"):
        op.add_column("games", sa.Column(name, sa.BigInteger()))
    for name in ("running_since", "ended_at"):
        op.add_column("games", sa.Column(name, sa.DateTime(timezone=True)))
    op.add_column("games", sa.Column("reason", sa.Text()))
    for name in ("clock_before", "clock_after"):
        op.add_column("moves", sa.Column(name, JSONB()))
    op.add_column("moves", sa.Column("message_id", sa.Uuid()))
    op.add_column("moves", sa.Column("expected_version", sa.BigInteger()))
    op.create_unique_constraint("uq_moves_message", "moves", ["game_id", "message_id"])


def downgrade() -> None:
    # A platform game has no representation in the old import-only schema.
    if op.get_bind().scalar(
        sa.text("SELECT EXISTS (SELECT 1 FROM games WHERE room_id IS NOT NULL)")
    ):
        raise RuntimeError("Cannot downgrade while platform games exist")
    for name in ("message_id", "expected_version", "clock_before", "clock_after"):
        op.drop_column("moves", name)
    for name in (
        "room_id",
        "version",
        "white_ms",
        "black_ms",
        "running_since",
        "ended_at",
        "reason",
    ):
        op.drop_column("games", name)
    op.drop_table("rooms")
