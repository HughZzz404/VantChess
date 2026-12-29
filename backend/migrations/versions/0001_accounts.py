"""Create users and their optional preferences."""

import sqlalchemy as sa
from alembic import op

revision = "0001_accounts"
down_revision = None
branch_labels = None
depends_on = None


def record_columns():
    return (
        sa.Column("id", sa.Uuid(), primary_key=True, server_default=sa.func.gen_random_uuid()),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
    )


def upgrade() -> None:
    op.create_table(
        "users",
        *record_columns(),
        sa.Column("username", sa.Text(), nullable=False),
        sa.Column("display_name", sa.Text(), nullable=False),
        sa.Column("password_hash", sa.Text(), nullable=False),
        sa.Column("role", sa.Text(), nullable=False, server_default="user"),
        sa.Column("status", sa.Text(), nullable=False, server_default="active"),
        sa.Column("last_login_at", sa.DateTime(timezone=True)),
        sa.CheckConstraint("btrim(username) <> ''", name="ck_users_username_nonempty"),
        sa.CheckConstraint("role IN ('user', 'admin')", name="ck_users_role"),
        sa.CheckConstraint("status IN ('active', 'disabled')", name="ck_users_status"),
    )
    op.create_index(
        "uq_users_username_normalized", "users", [sa.text("lower(btrim(username))")], unique=True
    )
    op.create_table(
        "user_preferences",
        *record_columns(),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False, unique=True),
        sa.Column("allow_takeback", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("theme", sa.Text(), nullable=False, server_default="dark"),
        sa.Column("board_flipped", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.CheckConstraint("theme IN ('dark', 'light')", name="ck_user_preferences_theme"),
    )


def downgrade() -> None:
    op.drop_table("user_preferences")
    op.drop_table("users")
