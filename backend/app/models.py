from __future__ import annotations

import os
from datetime import UTC, datetime
from pathlib import Path

from dotenv import load_dotenv
from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    String,
    create_engine,
    event,
)
from sqlalchemy.dialects.mysql import DATETIME as MYSQL_DATETIME
from sqlalchemy.engine import URL
from sqlalchemy.orm import (
    DeclarativeBase,
    Mapped,
    mapped_column,
    relationship,
    sessionmaker,
)

UTCDateTime = DateTime(timezone=True).with_variant(MYSQL_DATETIME(fsp=6), "mysql")


def now() -> datetime:
    return datetime.now(UTC)


def utc(value: datetime) -> datetime:
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value


class Base(DeclarativeBase):
    pass


class Station(Base):
    __tablename__ = "stations"
    id: Mapped[str] = mapped_column(String(12), primary_key=True)
    name: Mapped[str] = mapped_column(String(100))
    area: Mapped[str] = mapped_column(String(80))
    operator: Mapped[str] = mapped_column(String(50), index=True)
    lat: Mapped[float]
    lng: Mapped[float]
    rate: Mapped[int]
    site_kw: Mapped[int]
    points: Mapped[list[Point]] = relationship(
        back_populates="station", order_by="Point.id", cascade="all, delete-orphan"
    )


class Point(Base):
    __tablename__ = "charging_points"
    id: Mapped[str] = mapped_column(String(16), primary_key=True)
    station_id: Mapped[str] = mapped_column(ForeignKey("stations.id", ondelete="CASCADE"), index=True)
    connector: Mapped[str] = mapped_column(String(20))
    kw: Mapped[float]
    status: Mapped[str] = mapped_column(String(20))
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime, default=now)
    station: Mapped[Station] = relationship(back_populates="points")
    __table_args__ = (
        CheckConstraint("kw > 0", name="positive_power"),
        CheckConstraint(
            "status in ('available','reserved','charging','maintenance','faulted','offline')",
            name="point_status",
        ),
    )


class StatusEvent(Base):
    __tablename__ = "status_events"
    id: Mapped[int] = mapped_column(primary_key=True)
    point_id: Mapped[str] = mapped_column(ForeignKey("charging_points.id"), index=True)
    status: Mapped[str] = mapped_column(String(20))
    source: Mapped[str] = mapped_column(String(20))
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=now)


class OperatorSession(Base):
    __tablename__ = "operator_sessions"
    token_digest: Mapped[str] = mapped_column(String(64), primary_key=True)
    operator: Mapped[str] = mapped_column(String(50))
    expires_at: Mapped[datetime] = mapped_column(UTCDateTime, index=True)


def load_project_env() -> None:
    here = Path(__file__).resolve()
    for env_file in (here.parents[1] / ".env", here.parents[2] / ".env"):
        if env_file.is_file():
            load_dotenv(env_file, override=False)


def configured_database_url() -> str:
    load_project_env()
    if url := os.getenv("DATABASE_URL"):
        return url
    if host := os.getenv("MYSQL_HOST"):
        database_name = os.getenv("MYSQL_DATABASE") or os.environ["MYSQL_DB"]
        return URL.create(
            "mysql+pymysql",
            username=os.environ["MYSQL_USER"],
            password=os.environ["MYSQL_PASSWORD"],
            host=host,
            port=int(os.getenv("MYSQL_PORT", "3306")),
            database=database_name,
            query={"charset": "utf8mb4"},
        ).render_as_string(hide_password=False)
    if host := os.getenv("POSTGRES_HOST"):
        return URL.create(
            "postgresql+psycopg", username=os.environ["POSTGRES_USER"], password=os.environ["POSTGRES_PASSWORD"],
            host=host, port=int(os.getenv("POSTGRES_PORT", "5432")), database=os.environ["POSTGRES_DB"],
        ).render_as_string(hide_password=False)
    return "sqlite:///./evolt.sqlite3"


def database(url: str):
    engine = create_engine(url, pool_pre_ping=True)
    if engine.dialect.name == "sqlite":
        @event.listens_for(engine, "connect")
        def enable_integrity(connection, _record):
            connection.execute("PRAGMA foreign_keys = ON")
    return engine, sessionmaker(engine, expire_on_commit=False)
