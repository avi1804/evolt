import os

from alembic import command
from alembic.config import Config

from .models import configured_database_url


def main():
    os.environ.setdefault("POSTGRES_HOST", "db")
    os.environ["DATABASE_URL"] = configured_database_url()
    command.upgrade(Config("alembic.ini"), "head")
    os.execvp("uvicorn", ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--ws-max-size", "4096"])


if __name__ == "__main__":
    main()
