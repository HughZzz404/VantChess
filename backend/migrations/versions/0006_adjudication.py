"""Durable offers, connection state, takeback limits and command receipts."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0006_adjudication"
down_revision = "0005_rematch"
branch_labels = None
depends_on = None


def upgrade() -> None:
    for name in ("takeback_offer", "draw_offer"):
        op.add_column("games", sa.Column(name, JSONB()))
    for name in ("offline_since", "retry_at"):
        op.add_column("game_players", sa.Column(name, sa.DateTime(timezone=True)))
    op.add_column(
        "game_players",
        sa.Column("left_explicitly", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.add_column(
        "game_players",
        sa.Column("takeback_refusals", sa.Integer(), nullable=False, server_default="0"),
    )
    op.create_check_constraint(
        "ck_takeback_refusals", "game_players", "takeback_refusals BETWEEN 0 AND 10"
    )
    op.create_table(
        "game_actions",
        sa.Column("game_id", sa.Uuid(), sa.ForeignKey("games.id"), primary_key=True),
        sa.Column("message_id", sa.Uuid(), primary_key=True),
        sa.Column("color", sa.Text(), nullable=False),
        sa.Column("expected_version", sa.BigInteger(), nullable=False),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("payload", JSONB(), nullable=False),
        sa.UniqueConstraint("game_id", "expected_version"),
    )


def downgrade() -> None:
    if op.get_bind().scalar(sa.text("SELECT EXISTS (SELECT 1 FROM game_actions)")):
        raise RuntimeError("Cannot downgrade while game actions exist")
    op.drop_table("game_actions")
    op.drop_constraint("ck_takeback_refusals", "game_players")
    for name in ("retry_at", "takeback_refusals", "left_explicitly", "offline_since"):
        op.drop_column("game_players", name)
    for name in ("takeback_offer", "draw_offer"):
        op.drop_column("games", name)
