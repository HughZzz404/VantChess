import os

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import text
from starlette.websockets import WebSocketDisconnect

from app.config import BACKEND_ROOT
from app.main import create_app

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.getenv("VANTCHESS_INTEGRATION") != "1",
        reason="Set VANTCHESS_INTEGRATION=1 with local PostgreSQL and Redis running",
    ),
]

CREDENTIALS = {"username": "Knight", "password": "test-password-95"}
ORIGIN = "http://testserver"


@pytest.fixture
def client(empty_database):
    command.upgrade(Config(BACKEND_ROOT / "alembic.ini"), "head")
    with TestClient(create_app(), base_url=ORIGIN + "/api/v1/") as browser:
        yield browser


def csrf(client):
    response = client.get("session")
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    return {"Origin": ORIGIN, "X-CSRF-Token": response.json()["csrf_token"]}


def register(client, **fields):
    return client.post("users", json=CREDENTIALS | fields, headers=csrf(client))


def test_registration_is_private_and_does_not_grant_a_session(client):
    created = register(client, username=" Knight ")
    assert created.status_code == 201
    assert created.json()["username"] == created.json()["display_name"] == "Knight"
    assert created.json()["role"] == "user"
    assert "password" not in created.text
    assert client.get("session").json()["user"] is None
    assert register(client, username="knight").status_code == 409
    assert register(client, role="admin").status_code == 422
    invalid = register(client, password="short")
    assert invalid.status_code == 422
    assert "short" not in invalid.text


def login(client, **fields):
    return client.post("session", json=CREDENTIALS | fields, headers=csrf(client))


def test_login_rotates_credentials_and_logout_revokes_replayed_session(client):
    profile = register(client).json()
    guest = csrf(client)
    invalid = login(client, password="wrong-password")
    assert invalid.status_code == 401
    assert login(client, username="absent").json()["code"] == invalid.json()["code"]
    logged_in = login(client, username="knight")
    assert logged_in.status_code == 201
    assert "HttpOnly" in logged_in.headers["set-cookie"]
    assert "SameSite=lax" in logged_in.headers["set-cookie"]
    assert logged_in.json()["user"] == profile
    assert client.get("me").json() == profile
    assert client.get("session").json() == logged_in.json()
    token = client.cookies["vc_session"]
    assert token not in logged_in.text
    assert client.delete("session", headers=guest).status_code == 403
    assert client.delete("session", headers=csrf(client)).status_code == 204
    assert client.get("me").status_code == 401
    client.cookies.set("vc_session", token)
    assert client.get("me").status_code == 401


def test_profile_and_preferences_are_private_and_survive_login(client):
    register(client)
    login(client)
    headers = csrf(client)
    assert client.get("me/preferences").json() == {
        "allow_takeback": True,
        "board_flipped": False,
        "theme": "dark",
    }
    for path, data in [
        ("me", {"display_name": "  "}),
        ("me", {"display_name": "棋手", "role": "admin"}),
        ("me/preferences", {"theme": None}),
        ("me/preferences", {"theme": "invalid"}),
        ("me/preferences", {"allow_takeback": "false"}),
        ("me/preferences", {}),
    ]:
        assert client.patch(path, json=data, headers=headers).status_code == 422
    saved = client.patch("me", json={"display_name": " 白方骑士 "}, headers=headers).json()
    assert saved["display_name"] == "白方骑士"
    assert saved["username"] == "Knight"
    settings = {"theme": "light", "allow_takeback": False, "board_flipped": True}
    assert client.patch("me/preferences", json=settings, headers=headers).json() == settings
    client.delete("session", headers=headers)
    assert register(client, username="Queen").status_code == 201
    login(client, username="Queen")
    assert client.get("me/preferences").json()["theme"] == "dark"
    assert client.get("me").json()["display_name"] == "Queen"
    login(client)
    assert client.get("me").json() == saved
    assert client.get("me/preferences").json() == settings


def test_password_change_invalidates_every_session_of_only_this_account(client):
    register(client)
    login(client)
    headers = csrf(client)
    new_password = "next-test-password"
    with TestClient(create_app(), base_url=ORIGIN + "/api/v1/") as second:
        login(second)
        assert client.get("me").json() == second.get("me").json()
        body = {"old_password": "incorrect", "new_password": new_password}
        assert client.put("me/password", json=body, headers=headers).status_code == 403
        assert second.get("me").status_code == 200
        body["old_password"] = CREDENTIALS["password"]
        assert client.put("me/password", json=body, headers=headers).status_code == 204
        assert client.get("me").status_code == second.get("me").status_code == 401
        assert login(second).status_code == 401
        assert login(client, password=new_password).status_code == 201


def test_administration_rechecks_role_and_status_on_every_request(client, empty_database):
    assert client.get("admin/users").status_code == 401
    register(client)
    login(client)
    forbidden = client.get("admin/users")
    assert forbidden.status_code == 403
    assert forbidden.json()["code"] == "ADMIN_REQUIRED"

    with empty_database.begin() as conn:
        conn.execute(text("UPDATE users SET role='admin' WHERE username='Knight'"))
    users = client.get("admin/users").json()
    assert users["items"][0]["status"] == "active"
    assert "password" not in str(users)
    assert users["next_cursor"] is None
    with empty_database.begin() as conn:
        conn.execute(text("UPDATE users SET status='disabled' WHERE username='Knight'"))
    assert client.get("admin/users").status_code == 401
    assert client.get("me").status_code == 401
    assert login(client).status_code == 401


def test_websocket_rejects_foreign_origins_and_revoked_sessions(client):
    register(client)
    login(client)
    url = "ws://testserver/ws/v1/session"
    with pytest.raises(WebSocketDisconnect) as foreign:
        with client.websocket_connect(url, headers={"origin": "https://other.test"}):
            pytest.fail("foreign origin accepted")
    assert foreign.value.code == 4403
    cookie = client.cookies["vc_session"]
    with client.websocket_connect(url, headers={"origin": ORIGIN}) as socket:
        assert socket.receive_json() == {"type": "session.active"}
        assert client.delete("session", headers=csrf(client)).status_code == 204
        with pytest.raises(WebSocketDisconnect) as closed:
            socket.receive_json()
        assert closed.value.code == 4401
    client.cookies.set("vc_session", cookie)
    with pytest.raises(WebSocketDisconnect) as replay:
        with client.websocket_connect(url, headers={"origin": ORIGIN}):
            pytest.fail("revoked session accepted")
    assert replay.value.code == 4401


def test_registration_retries_are_scoped_to_the_guest_and_payload(client):
    headers = csrf(client) | {"Idempotency-Key": "attempt-1"}
    created = client.post("users", json=CREDENTIALS, headers=headers)
    retry = client.post("users", json=CREDENTIALS, headers=headers)
    assert retry.status_code == created.status_code == 201
    assert retry.json() == created.json()
    for changes in [{"username": "rook"}, {"password": "another-password"}]:
        assert client.post("users", json=CREDENTIALS | changes, headers=headers).status_code == 409
    client.cookies.clear()
    headers = csrf(client) | {"Idempotency-Key": "attempt-1"}
    assert (
        client.post("users", json=CREDENTIALS | {"username": "rook"}, headers=headers).status_code
        == 201
    )


def test_logout_preserves_another_login_but_expiry_denies_access(client, empty_database):
    register(client)
    login(client)
    with TestClient(create_app(), base_url=ORIGIN + "/api/v1/") as other:
        login(other)
        assert client.delete("session", headers=csrf(client)).status_code == 204
        assert other.get("me").json()["username"] == "Knight"
        with empty_database.begin() as conn:
            conn.execute(text("UPDATE login_sessions SET expires_at = now() - interval '1 second'"))
        assert other.get("me").status_code == 401
        assert other.get("session").json()["user"] is None


def test_registration_requires_a_guest_session(client):
    register(client)
    login(client)
    assert register(client, username="Another").status_code == 409
    assert client.get("me").json()["username"] == "Knight"
