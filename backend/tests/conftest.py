from uuid import uuid4

import pytest
from sqlalchemy import create_engine

from app.config import Settings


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
