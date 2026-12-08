import re

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, Response
from sqlalchemy import func, select

from .models import Account
from .passwords import operator_password_matches
from .schemas import AccountView, EmailLink, EmailRequest, OperatorLogin, ResetPassword, SignIn, SignedIn, SignUp, VehicleInput
from .service import REMEMBERED_AGE, SESSION_AGE, AuthService

COOKIE = "evolt_session"
LEGACY_COOKIE = "evolt_operator"
COOKIE_PATH = "/api/v1"
TOKEN = re.compile(r"^[A-Za-z0-9_-]{43}$")


def valid_token(value: str) -> str | None:
    return value if TOKEN.fullmatch(value) else None


def credentials(request: Request) -> tuple[str | None, str | None]:
    authorization = request.headers.get("authorization")
    if authorization:
        scheme, _, token = authorization.partition(" ")
        if scheme.lower() != "bearer" or not valid_token(token):
            raise HTTPException(401, "Invalid session credentials.")
        return token, None
    return valid_token(request.cookies.get(COOKIE, "")), valid_token(request.cookies.get(LEGACY_COOKIE, ""))


def auth_router(settings, service: AuthService):
    router = APIRouter(prefix="/api/v1/auth", tags=["auth"])

    def same_origin(request: Request):
        origin = request.headers.get("origin")
        if origin is not None:
            if origin not in settings.origins:
                raise HTTPException(403, "Request origin is not allowed.")
        elif COOKIE in request.cookies or LEGACY_COOKIE in request.cookies:
            raise HTTPException(403, "Request origin is required for browser sessions.")

    def actor(request: Request):
        return service.current(*credentials(request))

    def browser_origin(request: Request):
        if request.headers.get("origin") not in settings.origins:
            raise HTTPException(403, "Request origin is not allowed.")

    def operator(request: Request):
        identity = actor(request)
        if identity.role != "operator" or not identity.operator:
            raise HTTPException(403, "Operator access required.")
        return identity.operator

    def ip_limit(request: Request, action: str, maximum: int, seconds: int = 900):
        service.limit(action, request.client.host if request.client else "unknown", seconds, maximum)

    def clear_cookies(response: Response):
        for cookie in (COOKIE, LEGACY_COOKIE):
            response.delete_cookie(
                cookie, path=COOKIE_PATH, secure=settings.secure_cookie, httponly=True, samesite="strict",
            )

    def set_session_cookie(response: Response, token: str, remember: bool):
        response.delete_cookie(
            LEGACY_COOKIE, path=COOKIE_PATH, secure=settings.secure_cookie, httponly=True, samesite="strict",
        )
        response.set_cookie(
            COOKIE, token, max_age=int(REMEMBERED_AGE.total_seconds()) if remember else None,
            httponly=True, secure=settings.secure_cookie, samesite="strict", path=COOKIE_PATH,
        )

    @router.post("/signup", status_code=202, dependencies=[Depends(same_origin)])
    def signup(body: SignUp, request: Request, background: BackgroundTasks):
        ip_limit(request, "signup-ip", 10)
        service.limit("signup-account", body.email, 900, 5)
        if service.register(body):
            background.add_task(service.deliver_link, "verify", body.email)
        return {"status": "accepted"}

    @router.post("/signin", dependencies=[Depends(same_origin)], response_model=SignedIn, response_model_exclude_none=True)
    def signin(body: SignIn, request: Request, response: Response):
        if body.transport == "bearer" and (
            request.headers.get("origin") is not None or request.headers.get("sec-fetch-site") is not None
        ):
            raise HTTPException(400, "Browser clients use cookie sessions.")
        ip_limit(request, "signin-ip", 40)
        service.limit("signin-account", body.email, 900, 10)
        account, token = service.authenticate(body.email, body.password, body.remember, *credentials(request))
        if body.transport == "bearer":
            duration = REMEMBERED_AGE if body.remember else SESSION_AGE
            return SignedIn(account=account, access_token=token, token_type="bearer", expires_in=int(duration.total_seconds()))
        set_session_cookie(response, token, body.remember)
        return SignedIn(account=account)

    @router.get("/me", response_model=AccountView)
    def me(account: AccountView = Depends(actor)):
        return account

    @router.post("/logout", status_code=204, dependencies=[Depends(same_origin)])
    def logout(request: Request, response: Response):
        service.logout(*credentials(request))
        clear_cookies(response)

    @router.post("/verification/resend", status_code=202, dependencies=[Depends(same_origin)])
    def resend(body: EmailRequest, request: Request, background: BackgroundTasks):
        ip_limit(request, "verify-mail-ip", 12)
        service.limit("verify-mail-account", body.email, 900, 5)
        background.add_task(service.deliver_link, "verify", body.email)
        return {"status": "accepted"}

    @router.post("/verification/confirm", status_code=204, dependencies=[Depends(same_origin)])
    def verify(body: EmailLink, request: Request):
        ip_limit(request, "verify-link-ip", 30)
        service.consume_link(body.token, "verify")

    @router.post("/password/forgot", status_code=202, dependencies=[Depends(same_origin)])
    def forgot(body: EmailRequest, request: Request, background: BackgroundTasks):
        ip_limit(request, "reset-mail-ip", 12)
        service.limit("reset-mail-account", body.email, 900, 5)
        background.add_task(service.deliver_link, "reset", body.email)
        return {"status": "accepted"}

    @router.post("/password/reset/check", status_code=204, dependencies=[Depends(same_origin)])
    def check_reset(body: EmailLink, request: Request):
        ip_limit(request, "reset-check-ip", 40)
        service.valid_link(body.token, "reset")

    @router.post("/password/reset", status_code=204, dependencies=[Depends(same_origin)])
    def reset(body: ResetPassword, request: Request):
        ip_limit(request, "reset-link-ip", 30)
        service.consume_link(body.token, "reset", password=body.password)

    @router.put("/vehicle", dependencies=[Depends(same_origin)], response_model=AccountView)
    def vehicle(body: VehicleInput, account: AccountView = Depends(actor)):
        if account.role != "driver" or not account.id:
            raise HTTPException(403, "Driver access required.")
        return service.save_vehicle(account.id, body)

    @router.get("/admin/summary")
    def admin_summary(account: AccountView = Depends(actor)):
        if account.role != "admin":
            raise HTTPException(403, "Administrator access required.")
        with service.sessions() as session:
            total = session.scalar(select(func.count()).select_from(Account))
            verified = session.scalar(select(func.count()).select_from(Account).where(Account.verified_at.is_not(None)))
            return {"total_accounts": total, "verified_accounts": verified}

    @router.post("/operator", dependencies=[Depends(browser_origin)])
    def legacy_login(body: OperatorLogin, request: Request, response: Response):
        if not settings.operator_hash:
            raise HTTPException(503, "Operator password sign-in has not been configured.")
        ip_limit(request, "bootstrap-signin-ip", 8, seconds=60)
        service.limit("bootstrap-signin-operator", settings.operator, 60, 16)
        if not operator_password_matches(body.password, settings.operator_hash):
            service.record("signin_failed", operator=settings.operator)
            raise HTTPException(401, "Operator password is incorrect.")
        with service.write() as session:
            token = service.issue_session(session, None, settings.operator, False, *credentials(request))
            service.audit(session, "signed_in", operator=settings.operator)
        set_session_cookie(response, token, False)
        return {"operator": settings.operator}

    @router.delete("/operator", status_code=204, dependencies=[Depends(same_origin)])
    def legacy_logout(request: Request, response: Response):
        logout(request, response)

    return router, operator, same_origin
