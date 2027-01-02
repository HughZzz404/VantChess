from uuid import uuid4

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from play_support import ROOT, player
from sqlalchemy import create_engine

from app.config import BACKEND_ROOT, Settings
from app.main import create_app


@pytest.fixture
def isolated_services(monkeypatch):
    # Unit tests never reach the developer's database, even with a populated .env.
    monkeypatch.setenv("POSTGRES_HOST", "127.0.0.1")
    monkeypatch.setenv("POSTGRES_PORT", "1")
    monkeypatch.setenv("POSTGRES_PASSWORD", "fixture-secret")
    monkeypatch.setenv("REDIS_HOST", "127.0.0.1")
    monkeypatch.setenv("REDIS_PORT", "1")


@pytest.fixture
def empty_database(monkeypatch):
    name = f"vantchess_test_{uuid4().hex}"
    admin = create_engine(
        Settings().database_url.set(database="postgres"), isolation_level="AUTOCOMMIT"
    )
    with admin.connect() as conn:
        conn.exec_driver_sql(f'CREATE DATABASE "{name}"')
        try:
            monkeypatch.setenv("POSTGRES_DB", name)
            db = create_engine(Settings().database_url)
            try:
                yield db
            finally:
                db.dispose()
        finally:
            conn.exec_driver_sql(f'DROP DATABASE "{name}"')
    admin.dispose()


@pytest.fixture
def match(empty_database):
    command.upgrade(Config(BACKEND_ROOT / "alembic.ini"), "head")
    app = create_app()
    with TestClient(app, base_url=ROOT) as gateway:
        yield gateway, player(app, "Alice"), player(app, "Bob")
