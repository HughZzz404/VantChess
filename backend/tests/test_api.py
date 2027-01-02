import time
from threading import Event
from uuid import UUID

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import event

from app.main import create_app


@pytest.fixture
def app(isolated_services):
    return create_app()


def test_live_does_not_require_database_or_cache(app):
    with TestClient(app) as client:
        response = client.get("/api/v1/health/live")

    assert response.status_code == 200
    assert response.json() == {"status": "ok"}
    assert UUID(response.headers["x-request-id"]).version == 4


def test_shutdown_waits_for_inflight_clock_settlement(app, monkeypatch):
    started = Event()
    order = []

    def settling(state):
        started.set()
        time.sleep(0.15)
        order.append("settled")
        return []

    monkeypatch.setattr("app.game_socket.settle_due", settling)
    with TestClient(app):
        event.listen(app.state.db, "engine_disposed", lambda engine: order.append("disposed"))
        assert started.wait(timeout=3)
    assert order == ["settled", "disposed"]


def test_guest_writes_require_the_same_origin_and_browser_token(app):
    with TestClient(app) as client:
        bootstrap = client.get("/api/v1/session")
        assert bootstrap.status_code == 200
        assert bootstrap.json()["user"] is None
        token = bootstrap.json()["csrf_token"]
        for origin, value in [
            ("http://testserver", ""),
            ("https://other.test", token),
            ("", token),
        ]:
            response = client.post(
                "/api/v1/users",
                headers={"Origin": origin, "X-CSRF-Token": value},
                json={"username": "guest", "password": "unused-password"},
            )
            assert response.status_code == 403
            assert response.json()["code"] == "CSRF_FAILED"
            assert token not in response.text


def test_error_envelope_matches_request_and_preserves_allow_header(app):
    with TestClient(app) as client:
        response = client.post("/api/v1/health/live")

    assert response.status_code == 405
    assert "GET" in response.headers["allow"]
    assert response.json() == {
        "code": "METHOD_NOT_ALLOWED",
        "message": "请求方法不允许",
        "request_id": response.headers["x-request-id"],
    }


def test_validation_does_not_echo_private_input(app):
    @app.get("/test/validation")
    def for_validation(limit: int):
        return limit

    with TestClient(app) as client:
        response = client.get("/test/validation?limit=secret-value")

    assert response.status_code == 422
    assert response.json()["code"] == "VALIDATION_ERROR"
    assert response.json()["details"]["fields"] == ["query.limit"]
    assert "secret-value" not in response.text


def test_readiness_reports_unreachable_dependencies_without_credentials(app):
    with TestClient(app) as client:
        response = client.get("/api/v1/health")

    assert response.status_code == 503
    assert response.json() == {
        "code": "SERVICE_UNAVAILABLE",
        "message": "部分服务暂不可用",
        "request_id": response.headers["x-request-id"],
        "details": {"checks": {"postgres": "error", "redis": "error"}},
    }
    assert "fixture-secret" not in response.text


def test_unexpected_error_keeps_diagnostics_out_of_response(app):
    @app.get("/test/broken")
    def broken():
        raise RuntimeError("private diagnostics")

    with TestClient(app, raise_server_exceptions=False) as client:
        response = client.get("/test/broken")

    assert response.status_code == 500
    assert response.json() == {
        "code": "INTERNAL_ERROR",
        "message": "服务器内部错误",
        "request_id": response.headers["x-request-id"],
    }
    assert "private diagnostics" not in response.text
