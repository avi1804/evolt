import asyncio
import os
from contextlib import asynccontextmanager
from dataclasses import dataclass
from pathlib import Path
from threading import RLock
from typing import Literal

from alembic import command
from alembic.config import Config
from fastapi import Depends, FastAPI, HTTPException, Request, WebSocket
from fastapi.exceptions import RequestValidationError
from pydantic import BaseModel, ConfigDict
from sqlalchemy import func, inspect, select
from sqlalchemy.orm import selectinload
from starlette.concurrency import run_in_threadpool
from starlette.responses import JSONResponse
from starlette.websockets import WebSocketDisconnect

from .auth.http import auth_router
from .auth.mail import Mailer, MailSettings
from .auth.service import AuthService
from .models import (
    Base,
    Point,
    Station,
    StatusEvent,
    configured_database_url,
    database,
    now,
    utc,
)
from .simulation import OPERATORS, TRANSITIONS, change_status, seed_database, tick

PointStatus = Literal["available", "reserved", "charging", "maintenance", "faulted", "offline"]


@dataclass(frozen=True)
class Settings:
    database_url: str = "sqlite:///./evolt.sqlite3"
    origins: tuple[str, ...] = ("http://127.0.0.1:5173", "http://localhost:5173")
    operator: str = "VoltGrid"
    operator_hash: str = ""
    secure_cookie: bool = False
    seed: int = 3170701
    tick_seconds: float = 24
    mail: MailSettings = MailSettings()

    @classmethod
    def from_env(cls):
        defaults = cls()
        origins = os.getenv("EVOLT_ORIGINS")
        return cls(
            database_url=configured_database_url(),
            origins=tuple(value.strip() for value in origins.split(",") if value.strip()) if origins else defaults.origins,
            operator=os.getenv("EVOLT_OPERATOR", defaults.operator),
            operator_hash=os.getenv("EVOLT_OPERATOR_PASSWORD_HASH", ""),
            secure_cookie=os.getenv("EVOLT_SECURE_COOKIES") == "1",
            seed=int(os.getenv("EVOLT_SEED", defaults.seed)),
            tick_seconds=float(os.getenv("EVOLT_TICK_SECONDS", defaults.tick_seconds)),
            mail=MailSettings.from_env(),
        )


class Update(BaseModel):
    model_config = ConfigDict(extra="forbid")
    status: PointStatus


def point_data(point: Point):
    return dict(id=point.id, connector=point.connector, kw=point.kw, status=point.status,
                updated_at=utc(point.updated_at).isoformat())


def station_data(station: Station):
    return dict(id=station.id, name=station.name, area=station.area, operator=station.operator,
                lat=station.lat, lng=station.lng, rate=station.rate, site_kw=station.site_kw,
                points=[point_data(point) for point in station.points])


def create_app(settings: Settings):
    engine, sessions = database(settings.database_url)
    if settings.operator not in OPERATORS:
        raise ValueError("Configure EVOLT_OPERATOR with a seeded operator name.")
    if settings.mail.public_url.startswith("https://") and not settings.secure_cookie:
        raise ValueError("Set EVOLT_SECURE_COOKIES=1 for an HTTPS web origin.")
    auth = AuthService(sessions, engine.dialect.name, Mailer(settings.mail))
    routes, operator_session, require_origin = auth_router(settings, auth)
    writes = RLock()
    active_sockets = 0

    def bootstrap():
        if engine.dialect.name == "sqlite":
            Base.metadata.create_all(engine)
        elif not inspect(engine).has_table("stations"):
            alembic_ini = Path(__file__).resolve().parents[1] / "alembic.ini"
            if alembic_ini.is_file():
                cfg = Config(str(alembic_ini))
                cfg.attributes["connection_url"] = settings.database_url
                command.upgrade(cfg, "head")
        with sessions.begin() as session:
            seed_database(session, settings.seed)
        auth.cleanup()

    def advance():
        with writes, sessions.begin() as session:
            tick(session, settings.seed)

    async def simulate():
        while settings.tick_seconds > 0:
            await asyncio.sleep(settings.tick_seconds)
            await run_in_threadpool(advance)

    async def clean_auth():
        while True:
            await asyncio.sleep(3600)
            await run_in_threadpool(auth.cleanup)

    @asynccontextmanager
    async def lifespan(_app):
        await run_in_threadpool(bootstrap)
        tasks = (asyncio.create_task(simulate()), asyncio.create_task(clean_auth()))
        try:
            yield
        finally:
            for task in tasks:
                task.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)
            await run_in_threadpool(engine.dispose)

    app = FastAPI(title="Evolt API", version="1.0", lifespan=lifespan, docs_url="/api/docs",
                  openapi_url="/api/openapi.json", redoc_url=None)
    app.include_router(routes)

    @app.exception_handler(RequestValidationError)
    async def invalid_request(_request: Request, _error: RequestValidationError):
        return JSONResponse({"detail": "Invalid request fields."}, status_code=422)

    @app.middleware("http")
    async def secure_api(request: Request, call_next):
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        response.headers["Cache-Control"] = "no-store"
        if request.url.path.startswith("/api/v1/auth/"):
            response.headers["Referrer-Policy"] = "no-referrer"
            response.headers["Content-Security-Policy"] = "default-src 'none'; frame-ancestors 'none'"
        return response

    def snapshot():
        with writes, sessions() as session:
            stations = session.scalars(select(Station).options(selectinload(Station.points)).order_by(Station.id)).all()
            sequence = session.scalar(select(func.max(StatusEvent.id))) or 0
            return dict(simulated=True, sequence=sequence, server_time=now().isoformat(),
                        stations=[station_data(station) for station in stations])

    @app.get("/api/v1/health")
    def health():
        with sessions() as session:
            session.execute(select(1))
        return {"ok": True, "simulated": True}

    @app.get("/api/v1/stations")
    def stations():
        return snapshot()

    @app.get("/api/v1/stations/{station_id}")
    def station(station_id: str):
        with sessions() as session:
            record = session.get(Station, station_id)
            if record is None:
                raise HTTPException(404, "Station not found.")
            return station_data(record)

    @app.get("/api/v1/operator/stations")
    def operator_stations(operator: str = Depends(operator_session)):
        with sessions() as session:
            rows = session.scalars(select(Station).where(Station.operator == operator)
                                   .options(selectinload(Station.points)).order_by(Station.id)).all()
            return {"operator": operator, "stations": [station_data(station) for station in rows],
                    "transitions": TRANSITIONS}

    @app.patch("/api/v1/operator/points/{point_id}", dependencies=[Depends(require_origin)])
    def update_point(point_id: str, body: Update, operator: str = Depends(operator_session)):
        with writes, sessions.begin() as session:
            point = session.scalar(select(Point).join(Station).where(Point.id == point_id, Station.operator == operator)
                                   .with_for_update(of=Point))
            if point is None:
                raise HTTPException(404, "Charging point not found.")
            try:
                change_status(session, point, body.status, "operator")
            except ValueError as error:
                raise HTTPException(409, str(error)) from error
            return point_data(point)

    @app.websocket("/api/v1/stream")
    async def stream(socket: WebSocket):
        nonlocal active_sockets
        origin = socket.headers.get("origin")
        if (origin and origin not in settings.origins) or active_sockets >= 48:
            await socket.close(code=1008)
            return
        active_sockets += 1
        try:
            await socket.accept()
            while True:
                await socket.send_json(await run_in_threadpool(snapshot))
                try:
                    message = await asyncio.wait_for(socket.receive(), 3)
                    if message["type"] == "websocket.disconnect":
                        return
                    await socket.close(code=1008)
                    return
                except TimeoutError:
                    continue
        except WebSocketDisconnect:
            return
        finally:
            active_sockets -= 1

    return app


app = create_app(Settings.from_env())
