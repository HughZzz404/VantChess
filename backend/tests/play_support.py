from uuid import uuid4

from fastapi.testclient import TestClient

ROOT = "http://testserver/api/v1/"


def player(app, name):
    client = TestClient(app, base_url=ROOT)
    client.headers["Origin"] = "http://testserver"
    client.headers["X-CSRF-Token"] = client.get("session").json()["csrf_token"]
    data = {"username": name, "password": str(uuid4())}
    assert client.post("users", json=data).status_code == 201
    client.headers["X-CSRF-Token"] = client.post("session", json=data).json()["csrf_token"]
    return client


def create(host, **options):
    response = host.post("rooms", json=options, headers={"Idempotency-Key": str(uuid4())})
    assert response.status_code == 201, response.text
    return response.json()


def start(host, guest, control="10+5"):
    room = create(host, time_control=control)
    guest.post("rooms/join", json={"code": room["code"]})
    path = "rooms/" + room["id"] + "/ready"
    host.put(path, json={"ready": True})
    return guest.put(path, json={"ready": True}).json()["game_id"]


def connect(gateway, client, game_id, origin="http://testserver"):
    return gateway.websocket_connect(
        "ws://testserver/ws/v1/games/" + game_id,
        headers={"origin": origin, "cookie": "vc_session=" + client.cookies.get("vc_session", "")},
    )


def move(uci, version):
    return {"type": "move", "id": str(uuid4()), "expected_version": version, "data": {"uci": uci}}
