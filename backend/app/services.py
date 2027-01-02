import asyncio
from contextlib import asynccontextmanager
from datetime import UTC, datetime

from alembic.config import Config
from alembic.script import ScriptDirectory
from fastapi import FastAPI
from redis import Redis
from redis.backoff import NoBackoff
from redis.retry import Retry
from sqlalchemy import create_engine

from app.config import BACKEND_ROOT, Settings
from app.game_socket import timer


@asynccontextmanager
async def lifespan(app: FastAPI):
    config = Settings()
    migrations = ScriptDirectory.from_config(Config(BACKEND_ROOT / "alembic.ini"))
    app.state.schema_head = migrations.get_current_head()
    db = create_engine(
        config.database_url,
        hide_parameters=True,
        pool_pre_ping=True,
        pool_timeout=2,
        connect_args={"connect_timeout": 3, "options": "-c statement_timeout=3000"},
    )
    cache = Redis(
        host=config.redis_host,
        port=config.redis_port,
        socket_connect_timeout=2,
        socket_timeout=2,
        retry=Retry(NoBackoff(), 0),
    )
    app.state.db = db
    app.state.now = lambda: datetime.now(UTC)
    app.state.cache = cache
    app.state.guest_preview_limit = config.guest_preview_limit
    app.state.listeners = {}
    stop = asyncio.Event()
    task = asyncio.create_task(timer(app.state, stop))
    try:
        yield
    finally:
        # Cancelling a threadpool await does not stop the SQL transaction.
        stop.set()
        try:
            await task
        finally:
            cache.close()
            db.dispose()
