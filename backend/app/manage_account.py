import argparse
from getpass import getpass
from uuid import uuid4

from pydantic import ValidationError
from sqlalchemy.exc import IntegrityError

from .auth.models import Account
from .auth.passwords import password_hash
from .auth.schemas import SignUp
from .models import Base, configured_database_url, database, now
from .simulation import OPERATORS


def main():
    parser = argparse.ArgumentParser(description="Provision a verified EVOLT staff account.")
    parser.add_argument("--role", choices=("operator", "admin"), required=True)
    parser.add_argument("--email", required=True)
    parser.add_argument("--full-name", required=True)
    parser.add_argument("--operator", choices=OPERATORS)
    arguments = parser.parse_args()
    if (arguments.role == "operator") != bool(arguments.operator):
        parser.error("Choose an operator for an operator account only.")

    try:
        fields = SignUp(
            email=arguments.email, full_name=arguments.full_name, accept_terms=True,
            password=getpass("Staff password (15–128 characters): "),
        )
    except ValidationError:
        parser.error("Use a valid email, a full name and a password of 15–128 characters.")

    engine, sessions = database(configured_database_url())
    try:
        if engine.dialect.name == "sqlite":
            Base.metadata.create_all(engine)
        with sessions.begin() as session:
            session.add(Account(
                id=uuid4().hex, email=fields.email, full_name=fields.full_name, role=arguments.role,
                operator=arguments.operator, password_hash=password_hash(fields.password), verified_at=now(),
            ))
    except IntegrityError:
        parser.exit(1, "An account with this email already exists.\n")
    finally:
        engine.dispose()
    print(f"Created verified {arguments.role} account for {fields.email}.")


if __name__ == "__main__":
    main()
