from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, StringConstraints, field_validator

Password = Annotated[str, StringConstraints(min_length=15, max_length=128)]
Role = Literal["driver", "operator", "admin"]
LinkPurpose = Literal["verify", "reset"]
Connector = Literal["CCS2", "Type 2", "CHAdeMO", "GB/T"]


class Payload(BaseModel):
    model_config = ConfigDict(extra="forbid")


class EmailRequest(Payload):
    email: EmailStr

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str) -> str:
        normalized = value.casefold()
        if len(normalized) > 254:
            raise ValueError("Email address is too long.")
        return normalized


class SignUp(EmailRequest):
    full_name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=100)]
    password: Password
    accept_terms: Literal[True]


class SignIn(EmailRequest):
    password: str = Field(min_length=1, max_length=128)
    remember: bool = False
    transport: Literal["cookie", "bearer"] = "cookie"


class OperatorLogin(Payload):
    password: str = Field(min_length=12, max_length=128)


class EmailLink(Payload):
    token: Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]{43}$")]


class ResetPassword(EmailLink):
    password: Password


class VehicleInput(Payload):
    model: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
    connector: Connector | None = None


class AccountView(BaseModel):
    id: str | None
    full_name: str
    email: str | None
    role: Role
    operator: str | None
    vehicle_model: str | None = None
    vehicle_connector: Connector | None = None


class SignedIn(BaseModel):
    account: AccountView
    access_token: str | None = None
    token_type: Literal["bearer"] | None = None
    expires_in: int | None = None
