"""Create account, session, email token, rate limit and audit storage."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.mysql import DATETIME as MYSQL_DATETIME

revision = "002_auth_accounts"
down_revision = "001_foundation"
branch_labels = None
depends_on = None

UTC_DATETIME = sa.DateTime(timezone=True).with_variant(MYSQL_DATETIME(fsp=6), "mysql")


def upgrade():
    op.create_table(
        "accounts",
        sa.Column("id", sa.String(32), primary_key=True),
        sa.Column("email", sa.String(254), unique=True, nullable=False),
        sa.Column("full_name", sa.String(100), nullable=False),
        sa.Column("password_hash", sa.String(255), nullable=False),
        sa.Column("role", sa.String(16), nullable=False),
        sa.Column("operator", sa.String(50)),
        sa.Column("created_at", UTC_DATETIME, nullable=False),
        sa.Column("verified_at", UTC_DATETIME),
        sa.Column("terms_version", sa.String(16)),
        sa.Column("terms_accepted_at", UTC_DATETIME),
        sa.Column("vehicle_model", sa.String(80)),
        sa.Column("vehicle_connector", sa.String(16)),
        sa.CheckConstraint(
            "(role = 'operator' AND operator IS NOT NULL) OR "
            "(role IN ('driver', 'admin') AND operator IS NULL)",
            name="account_role_scope",
        ),
    )
    op.create_table(
        "auth_sessions",
        sa.Column("token_digest", sa.String(64), primary_key=True),
        sa.Column("account_id", sa.String(32), sa.ForeignKey("accounts.id", ondelete="CASCADE")),
        sa.Column("bootstrap_operator", sa.String(50)),
        sa.Column("expires_at", UTC_DATETIME, nullable=False),
        sa.CheckConstraint(
            "(account_id IS NULL AND bootstrap_operator IS NOT NULL) OR "
            "(account_id IS NOT NULL AND bootstrap_operator IS NULL)",
            name="session_identity",
        ),
    )
    op.create_table(
        "auth_email_tokens",
        sa.Column("token_digest", sa.String(64), primary_key=True),
        sa.Column("account_id", sa.String(32), sa.ForeignKey("accounts.id", ondelete="CASCADE"), nullable=False),
        sa.Column("purpose", sa.String(12), nullable=False),
        sa.Column("created_at", UTC_DATETIME, nullable=False),
        sa.Column("expires_at", UTC_DATETIME, nullable=False),
        sa.CheckConstraint("purpose IN ('verify', 'reset')", name="email_token_purpose"),
    )
    op.create_table(
        "auth_rate_windows",
        sa.Column("key", sa.String(64), primary_key=True),
        sa.Column("count", sa.Integer(), nullable=False),
        sa.Column("expires_at", UTC_DATETIME, nullable=False),
    )
    op.create_table(
        "auth_events",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("name", sa.String(40), nullable=False),
        sa.Column("account_id", sa.String(32), sa.ForeignKey("accounts.id", ondelete="SET NULL")),
        sa.Column("operator", sa.String(50)),
        sa.Column("created_at", UTC_DATETIME, nullable=False),
    )
    for table, column in (
        ("auth_sessions", "account_id"), ("auth_sessions", "expires_at"),
        ("auth_email_tokens", "account_id"), ("auth_email_tokens", "expires_at"),
        ("auth_rate_windows", "expires_at"), ("auth_events", "account_id"), ("auth_events", "created_at"),
    ):
        op.create_index(f"ix_{table}_{column}", table, [column])


def downgrade():
    for table in ("auth_events", "auth_rate_windows", "auth_email_tokens", "auth_sessions", "accounts"):
        op.drop_table(table)
