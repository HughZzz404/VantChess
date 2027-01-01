"""Keep rematch invitations separate from the immutable game result."""

import sqlalchemy as sa
from alembic import op

revision = "0005_rematch"
down_revision = "0004_play"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "rematches",
        sa.Column("game_id", sa.Uuid(), sa.ForeignKey("games.id"), primary_key=True),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.Column("offered_by", sa.Text(), nullable=False),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("next_game_id", sa.Uuid(), sa.ForeignKey("games.id"), unique=True),
        sa.CheckConstraint("offered_by IN ('white','black')", name="ck_rematches_side"),
        sa.CheckConstraint(
            "status IN ('pending','accepted','declined','cancelled','expired')",
            name="ck_rematches_status",
        ),
        sa.CheckConstraint(
            "(status = 'accepted') = (next_game_id IS NOT NULL)", name="ck_rematches_next"
        ),
    )


def downgrade() -> None:
    op.drop_table("rematches")
