import os
import smtplib
import ssl
from dataclasses import dataclass
from email.message import EmailMessage
from html import escape
from urllib.parse import urlsplit

from .schemas import LinkPurpose


@dataclass(frozen=True)
class MailSettings:
    public_url: str = "http://127.0.0.1:5173"
    host: str = "127.0.0.1"
    port: int = 1025
    mode: str = "plain"
    sender: str = "EVOLT <accounts@evolt.local>"
    username: str = ""
    password: str = ""

    def __post_init__(self):
        url = urlsplit(self.public_url)
        if (url.path not in ("", "/") or url.query or url.fragment or url.username or not url.hostname
                or url.scheme not in ("http", "https") or self.mode not in ("plain", "starttls", "tls")):
            raise ValueError("Configure an EVOLT web origin and a valid SMTP mode.")
        if url.hostname not in ("localhost", "127.0.0.1", "::1") and (
            url.scheme != "https" or self.mode == "plain"
        ):
            raise ValueError("Public account links require HTTPS and encrypted SMTP.")
        if self.mode == "plain" and (self.username or self.password):
            raise ValueError("SMTP authentication requires TLS.")
        if bool(self.username) != bool(self.password):
            raise ValueError("Set both EVOLT_SMTP_USERNAME and EVOLT_SMTP_PASSWORD.")

    @classmethod
    def from_env(cls):
        return cls(
            public_url=os.getenv("EVOLT_PUBLIC_URL", cls.public_url).rstrip("/"),
            host=os.getenv("EVOLT_SMTP_HOST", cls.host),
            port=int(os.getenv("EVOLT_SMTP_PORT", cls.port)),
            mode=os.getenv("EVOLT_SMTP_MODE", cls.mode),
            sender=os.getenv("EVOLT_MAIL_FROM", cls.sender),
            username=os.getenv("EVOLT_SMTP_USERNAME", ""),
            password=os.getenv("EVOLT_SMTP_PASSWORD", ""),
        )


class Mailer:
    def __init__(self, settings: MailSettings):
        self.settings = settings

    def send(self, purpose: LinkPurpose, email: str, token: str):
        settings = self.settings
        base = settings.public_url.rstrip("/")
        if purpose == "verify":
            title, path, expiry = "Verify your email", "verify-email", "24 hours"
            intro = "Confirm this email address to finish creating your EVOLT account."
        else:
            title, path, expiry = "Reset your password", "reset-password", "30 minutes"
            intro = "Use this link to choose a new password for your EVOLT account."
        url = f"{base}/{path}#token={token}"
        message = EmailMessage()
        message["Subject"] = f"{title} · EVOLT"
        message["From"] = settings.sender
        message["To"] = email
        note = f"This link expires in {expiry}. If you did not request it, you can ignore this email."
        message.set_content(f"EVOLT\n\n{title}\n\n{intro}\n\n{url}\n\n{note}")
        message.add_alternative(
            f"""<!doctype html><html lang="en"><body style="background:#f4f5ef;color:#0b0b0c;margin:0;padding:24px;font-family:Arial,sans-serif">
            <div style="max-width:520px;margin:auto;background:#fff;border-radius:16px;padding:32px">
            <img src="{escape(base)}/brand/wordmark.png" alt="EVOLT" width="132" style="display:block;height:auto">
            <h1 style="font-size:28px;margin:32px 0 12px">{title}</h1>
            <p style="line-height:1.6">{intro}</p>
            <p style="margin:28px 0"><a href="{escape(url)}" style="display:inline-block;background:#c6f432;color:#0b0c0b;padding:14px 20px;border-radius:8px;font-weight:bold;text-decoration:none">{title}</a></p>
            <p style="font-size:14px;color:#4e544a;line-height:1.6">{note}</p>
            </div></body></html>""",
            subtype="html",
        )
        tls = ssl.create_default_context()
        connection = (
            smtplib.SMTP_SSL(settings.host, settings.port, timeout=8, context=tls)
            if settings.mode == "tls" else smtplib.SMTP(settings.host, settings.port, timeout=8)
        )
        with connection:
            if settings.mode == "starttls":
                connection.starttls(context=tls)
            if settings.username:
                connection.login(settings.username, settings.password)
            connection.send_message(message)
