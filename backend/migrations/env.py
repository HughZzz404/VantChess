from alembic import context
from sqlalchemy import create_engine, pool

from app.config import Settings
from app.models import Base

url = Settings().database_url
options = {"target_metadata": Base.metadata, "compare_server_default": True}

if context.is_offline_mode():
    context.configure(url=url, literal_binds=True, **options)
    with context.begin_transaction():
        context.run_migrations()
else:
    engine = create_engine(url, poolclass=pool.NullPool)
    with engine.connect() as connection:
        context.configure(connection=connection, **options)
        with context.begin_transaction():
            context.run_migrations()
