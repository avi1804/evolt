import os

from alembic import context
from sqlalchemy import create_engine

from app.auth.models import Account
from app.models import configured_database_url

url = context.config.attributes.get("connection_url") or configured_database_url()
version_table_schema = os.getenv("EVOLT_ALEMBIC_SCHEMA") or None

if context.is_offline_mode():
    context.configure(url=url, target_metadata=Account.metadata, literal_binds=True,
                      version_table_schema=version_table_schema)
    with context.begin_transaction():
        context.run_migrations()
else:
    engine = create_engine(url)
    with engine.connect() as connection:
        context.configure(connection=connection, target_metadata=Account.metadata,
                          version_table_schema=version_table_schema)
        with context.begin_transaction():
            context.run_migrations()
