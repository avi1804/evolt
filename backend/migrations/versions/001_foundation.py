"""Station, charging point, status event and operator session tables."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.mysql import DATETIME as MYSQL_DATETIME

revision = "001_foundation"
down_revision = None
branch_labels = None
depends_on = None

UTC_DATETIME = sa.DateTime(timezone=True).with_variant(MYSQL_DATETIME(fsp=6), "mysql")


def upgrade():
    op.create_table(
        "stations", sa.Column("id", sa.String(12), primary_key=True),
        sa.Column("name", sa.String(100), nullable=False), sa.Column("area", sa.String(80), nullable=False),
        sa.Column("operator", sa.String(50), nullable=False), sa.Column("lat", sa.Float(), nullable=False),
        sa.Column("lng", sa.Float(), nullable=False), sa.Column("rate", sa.Integer(), nullable=False),
        sa.Column("site_kw", sa.Integer(), nullable=False),
    )
    op.create_index("ix_stations_operator", "stations", ["operator"])
    if op.get_context().dialect.name == "postgresql":
        op.execute("CREATE EXTENSION IF NOT EXISTS postgis")
        op.execute("CREATE INDEX ix_stations_location ON stations USING gist "
                   "((ST_SetSRID(ST_MakePoint(lng, lat), 4326)::geography))")
    op.create_table(
        "charging_points", sa.Column("id", sa.String(16), primary_key=True),
        sa.Column("station_id", sa.String(12), sa.ForeignKey("stations.id", ondelete="CASCADE"), nullable=False),
        sa.Column("connector", sa.String(20), nullable=False), sa.Column("kw", sa.Float(), nullable=False),
        sa.Column("status", sa.String(20), nullable=False), sa.Column("updated_at", UTC_DATETIME, nullable=False),
        sa.CheckConstraint("kw > 0", name="positive_power"),
        sa.CheckConstraint("status in ('available','reserved','charging','maintenance','faulted','offline')", name="point_status"),
    )
    op.create_index("ix_charging_points_station_id", "charging_points", ["station_id"])
    op.create_table(
        "status_events", sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("point_id", sa.String(16), sa.ForeignKey("charging_points.id"), nullable=False),
        sa.Column("status", sa.String(20), nullable=False), sa.Column("source", sa.String(20), nullable=False),
        sa.Column("created_at", UTC_DATETIME, nullable=False),
    )
    op.create_index("ix_status_events_point_id", "status_events", ["point_id"])
    op.create_table(
        "operator_sessions", sa.Column("token_digest", sa.String(64), primary_key=True),
        sa.Column("operator", sa.String(50), nullable=False),
        sa.Column("expires_at", UTC_DATETIME, nullable=False),
    )
    op.create_index("ix_operator_sessions_expires_at", "operator_sessions", ["expires_at"])


def downgrade():
    op.drop_table("operator_sessions")
    op.drop_table("status_events")
    op.drop_table("charging_points")
    op.drop_table("stations")
