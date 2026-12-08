import hashlib
import logging
import secrets
import smtplib
from contextlib import contextmanager
from datetime import UTC, datetime, timedelta
from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import delete, func, select, text
from sqlalchemy.dialects.mysql import insert as mysql_insert
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert

from ..models import OperatorSession, now, utc
from .mail import Mailer
from .models import Account, AuthEvent, AuthSession, EmailToken, RateWindow
from .passwords import password_hash, password_matches
from .schemas import AccountView, LinkPurpose, SignUp, VehicleInput

SESSION_AGE = timedelta(hours=4)
REMEMBERED_AGE = timedelta(days=30)
TERMS_VERSION = "2026-12-07"
LINK_AGE = {"verify": timedelta(hours=24), "reset": timedelta(minutes=30)}
LINK_ERROR = "This link is invalid, expired or already used."
logger = logging.getLogger(__name__)


def digest(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def public_account(account: Account) -> AccountView:
    return AccountView(
        id=account.id, full_name=account.full_name, email=account.email, role=account.role,
        operator=account.operator, vehicle_model=account.vehicle_model, vehicle_connector=account.vehicle_connector,
    )


def bootstrap_account(operator: str) -> AccountView:
    return AccountView(id=None, full_name=operator, email=None, role="operator", operator=operator)


class AuthService:
    def __init__(self, sessions, dialect: str, mailer: Mailer):
        self.sessions = sessions
        self.dialect = dialect
        self.sqlite = dialect == "sqlite"
        self.mysql = dialect == "mysql"
        self.insert = sqlite_insert if self.sqlite else pg_insert
        self.mailer = mailer
        self.dummy_hash = password_hash(secrets.token_urlsafe(32))

    @contextmanager
    def write(self):
        with self.sessions.begin() as session:
            if self.sqlite:
                session.execute(text("BEGIN IMMEDIATE"))
            yield session

    @staticmethod
    def audit(session, name: str, account_id: str | None = None, operator: str | None = None):
        session.add(AuthEvent(name=name, account_id=account_id, operator=operator))

    def record(self, name: str, account_id: str | None = None, operator: str | None = None):
        with self.write() as session:
            self.audit(session, name, account_id, operator)

    def limit(self, action: str, subject: str, seconds: int, maximum: int):
        epoch = int(now().timestamp())
        end = (epoch // seconds + 1) * seconds
        key = digest(f"{action}\x00{subject}\x00{end}")
        expires_at = datetime.fromtimestamp(end, UTC)
        if self.mysql:
            with self.write() as session:
                session.execute(
                    mysql_insert(RateWindow)
                    .prefix_with("IGNORE")
                    .values(key=key, count=0, expires_at=expires_at)
                )
                row = session.scalar(select(RateWindow).where(RateWindow.key == key).with_for_update())
                if row is not None and row.count < maximum:
                    row.count += 1
                    allowed = row.count
                else:
                    allowed = None
        else:
            statement = self.insert(RateWindow).values(key=key, count=1, expires_at=expires_at)
            statement = statement.on_conflict_do_update(
                index_elements=[RateWindow.key], set_={"count": RateWindow.count + 1},
                where=RateWindow.count < maximum,
            ).returning(RateWindow.count)
            with self.write() as session:
                allowed = session.scalar(statement)
        if allowed is None:
            raise HTTPException(429, "Too many requests. Please try again shortly.", headers={"Retry-After": str(end - epoch)})

    def register(self, body: SignUp) -> bool:
        timestamp = now()
        account_id = uuid4().hex
        hashed = password_hash(body.password)
        values = {
            "id": account_id, "email": body.email, "full_name": body.full_name, "password_hash": hashed,
            "role": "driver", "created_at": timestamp, "terms_version": TERMS_VERSION, "terms_accepted_at": timestamp,
        }
        if self.mysql:
            insert_account = mysql_insert(Account).prefix_with("IGNORE").values(**values)
            with self.write() as session:
                created = session.execute(insert_account).rowcount > 0
                if created:
                    self.audit(session, "account_registered", account_id)
            return created
        insert_account = self.insert(Account).values(**values).on_conflict_do_nothing(
            index_elements=[Account.email]
        ).returning(Account.id)
        with self.write() as session:
            created = session.scalar(insert_account)
            if created:
                self.audit(session, "account_registered", account_id)
        return bool(created)

    def deliver_link(self, purpose: LinkPurpose, email: str):
        timestamp = now()
        with self.write() as session:
            account = session.scalar(select(Account).where(Account.email == email).with_for_update())
            if not account or (purpose == "verify" and account.verified_at):
                return
            last = session.scalar(select(func.max(EmailToken.created_at)).where(
                EmailToken.account_id == account.id, EmailToken.purpose == purpose,
            ))
            if last and utc(last) > timestamp - timedelta(seconds=60):
                return
            token = secrets.token_urlsafe(32)
            token_hash = digest(token)
            session.add(EmailToken(
                token_digest=token_hash, account_id=account.id, purpose=purpose,
                created_at=timestamp, expires_at=timestamp + LINK_AGE[purpose],
            ))
            account_id = account.id
        try:
            self.mailer.send(purpose, email, token)
        except (OSError, smtplib.SMTPException, ValueError):
            with self.write() as session:
                session.execute(delete(EmailToken).where(EmailToken.token_digest == token_hash))
                self.audit(session, f"{purpose}_email_failed", account_id)
            logger.warning("EVOLT %s email delivery failed. Check SMTP configuration.", purpose)
        else:
            self.record(f"{purpose}_email_sent", account_id)

    def authenticate(self, email: str, password: str, remember: bool, previous, legacy):
        with self.sessions() as session:
            found = session.scalar(select(Account).where(Account.email == email))
            credential = found.password_hash if found else self.dummy_hash
        matches = password_matches(password, credential)
        if found is None or not matches:
            self.record("signin_failed", found.id if found else None)
            raise HTTPException(401, "Email or password is incorrect.")
        with self.write() as session:
            account = session.get(Account, found.id, with_for_update=True)
            if account and account.password_hash == credential and account.verified_at:
                token = self.issue_session(session, account.id, None, remember, previous, legacy)
                self.audit(session, "signed_in", account.id)
                return public_account(account), token
            if account and account.password_hash == credential and not account.verified_at:
                failure = HTTPException(403, "Verify your email before signing in.")
            else:
                failure = HTTPException(401, "Email or password is incorrect.")
            self.audit(session, "signin_failed", account.id if account else None)
        raise failure

    def issue_session(self, session, account_id, operator, remember, previous, legacy):
        self.invalidate_requests(session, previous, legacy)
        token = secrets.token_urlsafe(32)
        session.add(AuthSession(
            token_digest=digest(token), account_id=account_id, bootstrap_operator=operator,
            expires_at=now() + (REMEMBERED_AGE if remember else SESSION_AGE),
        ))
        return token

    @staticmethod
    def invalidate_requests(session, token, legacy):
        if token:
            session.execute(delete(AuthSession).where(AuthSession.token_digest == digest(token)))
        if legacy:
            session.execute(delete(OperatorSession).where(OperatorSession.token_digest == digest(legacy)))

    def current(self, token: str | None, legacy: str | None = None) -> AccountView:
        with self.sessions() as session:
            if token:
                credential = session.get(AuthSession, digest(token))
                if credential and utc(credential.expires_at) > now():
                    if credential.bootstrap_operator:
                        return bootstrap_account(credential.bootstrap_operator)
                    account = session.get(Account, credential.account_id)
                    if account and account.verified_at:
                        return public_account(account)
            elif legacy:
                credential = session.get(OperatorSession, digest(legacy))
                if credential and utc(credential.expires_at) > now():
                    return bootstrap_account(credential.operator)
        raise HTTPException(401, "Sign in to continue.")

    def logout(self, token, legacy):
        try:
            actor = self.current(token, legacy)
        except HTTPException:
            actor = None
        with self.write() as session:
            self.invalidate_requests(session, token, legacy)
            if actor:
                self.audit(session, "signed_out", actor.id, actor.operator)

    def valid_link(self, token: str, purpose: LinkPurpose):
        with self.sessions() as session:
            link = session.get(EmailToken, digest(token))
            if not link or link.purpose != purpose or utc(link.expires_at) <= now():
                raise HTTPException(400, LINK_ERROR)

    def consume_link(self, token: str, purpose: LinkPurpose, password: str | None = None):
        self.valid_link(token, purpose)
        hashed = password_hash(password) if password is not None else None
        token_hash = digest(token)
        with self.write() as session:
            account_id = session.scalar(select(EmailToken.account_id).where(EmailToken.token_digest == token_hash))
            # Lock the account before re-reading the token so login, resend and other links serialize.
            account = session.get(Account, account_id, with_for_update=True) if account_id else None
            link = session.get(EmailToken, token_hash, with_for_update=True)
            if not account or not link or link.purpose != purpose or utc(link.expires_at) <= now():
                raise HTTPException(400, LINK_ERROR)
            if purpose == "verify":
                account.verified_at = now()
                self.audit(session, "email_verified", account.id)
            else:
                account.password_hash = hashed
                session.execute(delete(AuthSession).where(AuthSession.account_id == account.id))
                self.audit(session, "password_reset", account.id)
            session.execute(delete(EmailToken).where(
                EmailToken.account_id == account.id, EmailToken.purpose == purpose,
            ))

    def save_vehicle(self, account_id: str, body: VehicleInput):
        with self.write() as session:
            account = session.get(Account, account_id, with_for_update=True)
            if not account or account.role != "driver":
                raise HTTPException(403, "Driver access required.")
            account.vehicle_model, account.vehicle_connector = body.model, body.connector
            return public_account(account)

    def cleanup(self):
        timestamp = now()
        with self.write() as session:
            for model in (AuthSession, OperatorSession, EmailToken, RateWindow):
                session.execute(delete(model).where(model.expires_at <= timestamp))
