import os
import re
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from email import policy
from email.parser import BytesParser
from threading import Thread
from uuid import uuid4

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from smtp_capture import SmtpCapture
from sqlalchemy import create_engine, select, text, update
from sqlalchemy.engine import make_url

from app.auth.http import COOKIE
from app.auth.mail import MailSettings
from app.auth.models import Account, AuthEvent, AuthSession, EmailToken
from app.auth.passwords import password_hash
from app.auth.service import digest
from app.main import Settings, create_app
from app.models import database, now

ORIGIN = {"Origin": "http://127.0.0.1:5173"}
EMAIL = "driver@example.com"
PASSWORD = "three charged journeys ahead"
NEW_PASSWORD = "unhurried electric road trips"


@pytest.fixture
def auth_database(tmp_path, monkeypatch):
    target = os.getenv("EVOLT_AUTH_TEST_DATABASE_URL")
    if not target:
        yield f"sqlite:///{(tmp_path / 'auth.sqlite3').as_posix()}"
        return
    parsed = make_url(target)
    backend = parsed.get_backend_name()
    if backend == "mysql":
        schema = f"evolt_auth_test_{uuid4().hex}"
        root = create_engine(parsed.set(database=""))
        with root.begin() as connection:
            connection.execute(text(f"CREATE DATABASE `{schema}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"))
        try:
            scoped = parsed.set(database=schema).update_query_dict({"charset": "utf8mb4"})
            url = scoped.render_as_string(hide_password=False)
            monkeypatch.setenv("DATABASE_URL", url)
            command.upgrade(Config("alembic.ini"), "head")
            yield url
        finally:
            with root.begin() as connection:
                connection.execute(text(f"DROP DATABASE IF EXISTS `{schema}`"))
            root.dispose()
        return
    if backend != "postgresql":
        pytest.fail("EVOLT_AUTH_TEST_DATABASE_URL must point to a disposable PostgreSQL or MySQL database.")
    schema = f"evolt_auth_test_{uuid4().hex}"
    root = create_engine(parsed)
    with root.begin() as connection:
        connection.execute(text(f"CREATE SCHEMA {schema}"))
    try:
        scoped = parsed.update_query_dict({"options": f"-csearch_path={schema},public"})
        url = scoped.render_as_string(hide_password=False)
        monkeypatch.setenv("DATABASE_URL", url)
        monkeypatch.setenv("EVOLT_ALEMBIC_SCHEMA", schema)
        command.upgrade(Config("alembic.ini"), "head")
        yield url
    finally:
        with root.begin() as connection:
            connection.execute(text(f"DROP SCHEMA {schema} CASCADE"))
        root.dispose()


@pytest.fixture
def auth(tmp_path, auth_database):
    url = auth_database
    with SmtpCapture(tmp_path / "mailbox") as smtp:
        thread = Thread(target=smtp.serve_forever, daemon=True)
        thread.start()
        settings = Settings(database_url=url, tick_seconds=0, mail=MailSettings(port=smtp.server_address[1]))
        engine, sessions = database(url)
        try:
            with TestClient(create_app(settings)) as client:
                yield client, smtp.mailbox, sessions
        finally:
            engine.dispose()
            smtp.shutdown()
            thread.join()


def call(client, endpoint, body=None):
    return client.post(f"/api/v1/auth/{endpoint}", json=body, headers=ORIGIN)


def signup(client, email=EMAIL, password=PASSWORD, **extra):
    return call(client, "signup", {"email": email, "password": password, "full_name": "Alex Driver", "accept_terms": True, **extra})


def login(client, password=PASSWORD, email=EMAIL, **extra):
    return call(client, "signin", {"email": email, "password": password, **extra})


def messages(mailbox, purpose):
    for path in mailbox.glob("*.eml"):
        message = BytesParser(policy=policy.default).parsebytes(path.read_bytes())
        plain = message.get_body(preferencelist=("plain",)).get_content()
        match = re.search(rf"/{purpose}#token=([A-Za-z0-9_-]{{43}})", plain)
        if match:
            yield match.group(1), message


def verify(client, mailbox):
    (token, message), = list(messages(mailbox, "verify-email"))
    assert "EVOLT" in message["Subject"]
    assert "/brand/wordmark.png" in message.get_body(preferencelist=("html",)).get_content()
    assert call(client, "verification/confirm", {"token": token}).status_code == 204
    assert call(client, "verification/confirm", {"token": token}).status_code == 400
    return token


def test_registration_verification_signin_and_logout(auth):
    client, mailbox, sessions = auth
    assert client.get("/api/v1/auth/me").status_code == 401
    assert signup(client, email="bad email").status_code == 422
    assert signup(client, password="weak").status_code == 422
    assert signup(client, accept_terms=False).status_code == 422
    assert signup(client, role="operator").status_code == 422
    assert signup(client, email=EMAIL.upper()).status_code == 202
    duplicate = signup(client, password=NEW_PASSWORD)
    assert duplicate.status_code == 202
    assert duplicate.json() == {"status": "accepted"}
    assert call(client, "verification/resend", {"email": EMAIL}).status_code == 202
    assert len(list(messages(mailbox, "verify-email"))) == 1
    assert login(client).status_code == 403
    assert login(client, password=NEW_PASSWORD).status_code == 401
    token = verify(client, mailbox)

    response = login(client, remember=True)
    assert response.status_code == 200
    assert response.json()["account"]["role"] == "driver"
    assert "access_token" not in response.json()
    cookie = next(value for value in response.headers.get_list("set-cookie") if value.startswith(COOKIE + "="))
    assert "HttpOnly" in cookie and "SameSite=strict" in cookie and "Max-Age=2592000" in cookie
    raw_session = client.cookies.get(COOKIE)
    with sessions() as session:
        account, = session.scalars(select(Account)).all()
        assert account.password_hash.startswith("$argon2id$") and account.terms_accepted_at
        assert session.get(EmailToken, digest(token)) is None
        assert session.get(AuthSession, raw_session) is None
        assert session.get(AuthSession, digest(raw_session)) is not None
    assert client.get("/api/v1/operator/stations").status_code == 403
    assert client.get("/api/v1/auth/admin/summary").status_code == 403
    assert client.put("/api/v1/auth/vehicle", json={"model": "Nexon EV"}).status_code == 403
    assert client.put("/api/v1/auth/vehicle", headers={"Origin": "https://example.org"}, json={"model": "Nexon EV"}).status_code == 403
    changed = client.put("/api/v1/auth/vehicle", headers=ORIGIN, json={"model": "Nexon EV", "connector": "CCS2"})
    assert changed.json()["vehicle_model"] == "Nexon EV"
    assert call(client, "logout").status_code == 204
    assert client.get("/api/v1/auth/me", headers={"Authorization": "Bearer " + raw_session}).status_code == 401
    with sessions() as session:
        events = set(session.scalars(select(AuthEvent.name)))
        assert {"account_registered", "verify_email_sent", "email_verified", "signed_in", "signin_failed", "signed_out"} <= events


def test_expired_and_single_use_password_reset_revokes_all_sessions(auth):
    client, mailbox, sessions = auth
    assert signup(client).status_code == 202
    verify(client, mailbox)
    assert login(client).status_code == 200
    first = client.cookies.get(COOKIE)
    assert login(client).status_code == 200
    second = client.cookies.get(COOKIE)
    assert first != second
    assert client.get("/api/v1/auth/me", headers={"Authorization": "Bearer " + first}).status_code == 401
    native = client.post("/api/v1/auth/signin", json={"email": EMAIL, "password": PASSWORD, "transport": "bearer"})
    native_token = native.json()["access_token"] if native.is_success else None
    assert native.status_code == 403 and native_token is None
    mobile_login = client.post(
        "/api/v1/auth/signin", json={"email": EMAIL, "password": PASSWORD, "transport": "bearer"},
        headers={"Cookie": ""},
    )
    assert mobile_login.status_code == 200
    mobile_token = mobile_login.json()["access_token"]
    assert client.get("/api/v1/auth/me", headers={"Authorization": "Bearer " + mobile_token}).status_code == 200

    unknown = call(client, "password/forgot", {"email": "nobody@example.com"})
    known = call(client, "password/forgot", {"email": EMAIL})
    assert known.status_code == unknown.status_code == 202 and known.json() == unknown.json()
    (expired, _), = list(messages(mailbox, "reset-password"))
    with sessions.begin() as session:
        session.execute(update(EmailToken).where(EmailToken.token_digest == digest(expired)).values(
            expires_at=now() - timedelta(seconds=1), created_at=now() - timedelta(minutes=31),
        ))
    assert call(client, "password/reset/check", {"token": expired}).status_code == 400
    assert call(client, "password/reset", {"token": expired, "password": NEW_PASSWORD}).status_code == 400
    assert call(client, "password/forgot", {"email": EMAIL}).status_code == 202
    fresh, = [token for token, _ in messages(mailbox, "reset-password") if token != expired]
    assert call(client, "password/reset/check", {"token": fresh}).status_code == 204
    assert call(client, "password/reset", {"token": fresh, "password": "short"}).status_code == 422

    def reset():
        return call(client, "password/reset", {"token": fresh, "password": NEW_PASSWORD}).status_code

    with ThreadPoolExecutor(max_workers=2) as workers:
        assert sorted(workers.map(lambda _: reset(), range(2))) == [204, 400]
    for revoked in (second, mobile_token):
        assert client.get("/api/v1/auth/me", headers={"Authorization": "Bearer " + revoked}).status_code == 401
    assert login(client).status_code == 401
    assert login(client, password=NEW_PASSWORD).status_code == 200


def test_resend_replaces_expired_link_and_expired_session_is_rejected(auth):
    client, mailbox, sessions = auth
    assert signup(client).status_code == 202
    (expired, _), = list(messages(mailbox, "verify-email"))
    with sessions.begin() as session:
        session.execute(update(EmailToken).values(
            expires_at=now() - timedelta(seconds=1), created_at=now() - timedelta(hours=25),
        ))
    assert call(client, "verification/confirm", {"token": expired}).status_code == 400
    assert call(client, "verification/resend", {"email": EMAIL}).status_code == 202
    fresh, = [token for token, _ in messages(mailbox, "verify-email") if token != expired]
    assert call(client, "verification/confirm", {"token": fresh}).status_code == 204
    assert login(client).status_code == 200
    with sessions.begin() as session:
        session.execute(update(AuthSession).values(expires_at=now() - timedelta(seconds=1)))
    assert client.get("/api/v1/auth/me").status_code == 401


def test_staff_permissions_and_brute_force_protection(auth):
    client, _, sessions = auth
    operator_email = "operator@example.com"
    admin_email = "admin@example.com"
    hashed = password_hash(PASSWORD)
    with sessions.begin() as session:
        session.add_all([
            Account(id=uuid4().hex, email=operator_email, full_name="Station Operator", role="operator",
                    operator="VoltGrid", password_hash=hashed, verified_at=now()),
            Account(id=uuid4().hex, email=admin_email, full_name="Evolt Admin", role="admin",
                    password_hash=hashed, verified_at=now()),
        ])
    for _ in range(10):
        assert login(client, password="incorrect-guess").status_code == 401
    limited = login(client)
    assert limited.status_code == 429 and int(limited.headers["Retry-After"]) > 0
    assert login(client, email=operator_email).json()["account"]["role"] == "operator"
    assert client.get("/api/v1/operator/stations").json()["operator"] == "VoltGrid"
    assert client.get("/api/v1/auth/admin/summary").status_code == 403
    assert login(client, email=admin_email).json()["account"]["role"] == "admin"
    assert client.get("/api/v1/auth/admin/summary").json() == {"total_accounts": 2, "verified_accounts": 2}
    assert client.get("/api/v1/operator/stations").status_code == 403
