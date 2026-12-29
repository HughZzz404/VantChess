import os
from uuid import uuid4

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.exc import IntegrityError

from app.config import BACKEND_ROOT, Settings
from app.main import app

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.getenv("VANTCHESS_INTEGRATION") != "1",
        reason="Set VANTCHESS_INTEGRATION=1 with local PostgreSQL and Redis running",
    ),
]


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


def test_empty_database_round_trip_and_readiness(empty_database):
    config = Config(BACKEND_ROOT / "alembic.ini")
    tables = {"users", "user_preferences"}
    assert not inspect(empty_database).get_table_names()
    command.upgrade(config, "head")
    assert tables <= set(inspect(empty_database).get_table_names())
    command.check(config)
    command.downgrade(config, "base")
    assert not tables.intersection(inspect(empty_database).get_table_names())

    with TestClient(app) as client:
        unavailable = client.get("/api/v1/health")
        assert unavailable.status_code == 503
        assert unavailable.json()["details"]["checks"] == {"postgres": "error", "redis": "ok"}
        command.upgrade(config, "head")
        ready = client.get("/api/v1/health")
        assert ready.status_code == 200
        assert ready.json() == {"status": "ok", "checks": {"postgres": "ok", "redis": "ok"}}

        with empty_database.begin() as conn:
            conn.exec_driver_sql("UPDATE alembic_version SET version_num = 'other_revision'")
        assert client.get("/api/v1/health").status_code == 503


def test_initial_account_constraints(empty_database):
    command.upgrade(Config(BACKEND_ROOT / "alembic.ini"), "head")
    insert = text(
        "INSERT INTO users (username, display_name, password_hash) "
        "VALUES (:username, 'Player', 'test-only') RETURNING id, role, status"
    )
    with empty_database.begin() as conn:
        user_id, role, status = conn.execute(insert, {"username": "Player"}).one()
        assert (role, status) == ("user", "active")
        with pytest.raises(IntegrityError), conn.begin_nested():
            conn.execute(insert, {"username": " player "})

        add_preferences = text(
            "INSERT INTO user_preferences (user_id) VALUES (:user_id) "
            "RETURNING theme, board_flipped"
        )
        assert conn.execute(add_preferences, {"user_id": user_id}).one() == ("dark", False)
        with pytest.raises(IntegrityError), conn.begin_nested():
            conn.execute(add_preferences, {"user_id": user_id})
