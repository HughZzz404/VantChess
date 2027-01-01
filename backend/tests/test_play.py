import os
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from app.config import BACKEND_ROOT
from app.main import create_app

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(os.getenv("VANTCHESS_INTEGRATION") != "1", reason="Needs isolated services"),
]
ROOT = "http://testserver/api/v1/"


def player(app, name):
    client = TestClient(app, base_url=ROOT)
    client.headers["Origin"] = "http://testserver"
    client.headers["X-CSRF-Token"] = client.get("session").json()["csrf_token"]
    data = {"username": name, "password": str(uuid4())}
    assert client.post("users", json=data).status_code == 201
    client.headers["X-CSRF-Token"] = client.post("session", json=data).json()["csrf_token"]
    return client


@pytest.fixture
def match(empty_database):
    command.upgrade(Config(BACKEND_ROOT / "alembic.ini"), "head")
    app = create_app()
    with TestClient(app, base_url=ROOT) as gateway:
        yield gateway, player(app, "Alice"), player(app, "Bob")


def create(host, **options):
    response = host.post("rooms", json=options, headers={"Idempotency-Key": str(uuid4())})
    assert response.status_code == 201, response.text
    return response.json()


def test_one_seat_and_one_game_even_when_requests_race(match):
    gateway, host, guest = match
    other = player(gateway.app, "Charlie")
    room = create(host, color="black")
    assert room["time_control"] == "10+0" and room["color"] == "black"
    path = "rooms/" + room["id"]
    assert guest.get(path).status_code == 404
    assert gateway.post("rooms/join", json={"code": room["code"]}).status_code == 401

    def join(client):
        return client.post("rooms/join", json={"code": room["code"]})

    assert join(host).status_code == 409
    with ThreadPoolExecutor(2) as pool:
        replies = list(pool.map(join, [guest, other]))
        assert sorted(r.status_code for r in replies) == [200, 409]
        winner = [guest, other][next(i for i, r in enumerate(replies) if r.status_code == 200)]
        assert winner.get(path).json()["color"] == "white"

        def ready(client):
            return client.put(path + "/ready", json={"ready": True}).json()["game_id"]

        assert ready(host) is None
        first, second = pool.map(ready, [winner, winner])
    assert first and first == second == ready(host) == host.get(path).json()["game_id"]
    assert winner.get("rooms").json()[0]["game_id"] == first
    assert host.delete(path + "/seat").status_code == 409


def test_invitation_retry_leave_and_replacement(match):
    _, host, guest = match
    key = {"Idempotency-Key": "same-room"}
    room = host.post("rooms", json={}, headers=key).json()
    assert host.post("rooms", json={}, headers=key).json() == room
    assert host.post("rooms", json={"color": "black"}, headers=key).status_code == 409
    assert host.post("rooms", json={"time_control": "1+2"}, headers=key).status_code == 422
    assert (
        host.post("rooms", json={}, headers={"Origin": "https://elsewhere.test", **key}).status_code
        == 403
    )
    invite = {"invite": room["invite_url"].split("=")[1]}
    path = "rooms/" + room["id"]
    assert host.put(path + "/ready", json={"ready": True}).status_code == 409
    assert guest.post("rooms/join", json={**invite, "code": room["code"]}).status_code == 422
    assert guest.post("rooms/join", json=invite).json()["color"] == "black"
    for state in (True, False, True):
        assert guest.put(path + "/ready", json={"ready": state}).json()["black"]["ready"] == state
    assert host.delete(path + "/seat").status_code == 204
    assert host.get(path).status_code == 404
    info = guest.get(path).json()
    assert info["white"] is None and info["black"] == {"ready": False, "name": "Bob"}
    assert guest.delete(path + "/seat").status_code == 204
    assert host.post("rooms/join", json=invite).status_code == 404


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


def test_ten_plus_five_lost_reply_and_reconnect(match):
    gateway, host, guest = match
    now = datetime(2027, 1, 1, tzinfo=UTC)
    gateway.app.state.now = lambda: now
    game = start(host, guest)
    first = move("e2e4", 0)
    with connect(gateway, guest, game) as black:
        snap = black.receive_json()
        assert snap["type"] == "snapshot" and snap["data"]["white_ms"] == 600000
        with connect(gateway, host, game) as white:
            assert white.receive_json()["data"]["turn"] == "white"
            now += timedelta(milliseconds=1800)
            white.send_json(first)
            ack = black.receive_json()
            assert ack["type"] == "move.accepted" and ack["version"] == 1
            assert ack["data"]["white_ms"] == 603200
            assert ack["data"]["black_ms"] == 600000
        now += timedelta(seconds=2)
        with connect(gateway, host, game) as again:
            recovered = again.receive_json()
            again.send_json(first)
            repeated = again.receive_json()
            assert repeated["reply_to"] == first["id"]
            assert repeated["version"] == recovered["version"] == 1
            assert repeated["data"]["white_ms"] == 603200
            assert repeated["data"]["black_ms"] == 598000
            assert repeated["data"]["moves"] == [{"uci": "e2e4", "san": "e4"}]
            again.send_json({**first, "data": {"uci": "d2d4"}})
            assert again.receive_json()["data"]["code"] == "ID_CONFLICT"
            black.send_json(move("e7e5", 1))
            second = black.receive_json()
            assert second["data"]["black_ms"] == 603000
            assert again.receive_json()["data"]["fen"] == second["data"]["fen"]
            again.send_json(first)
            assert again.receive_json()["version"] == 2


@pytest.mark.parametrize(
    "control,initial,increment",
    [
        ("3+0", 180000, 0),
        ("5+0", 300000, 0),
        ("10+0", 600000, 0),
        ("10+5", 600000, 5000),
        ("15+10", 900000, 10000),
    ],
)
def test_clocks_turn_and_stale_command(match, control, initial, increment):
    gateway, host, guest = match
    now = datetime.now(UTC)
    gateway.app.state.now = lambda: now
    game = start(host, guest, control)
    with connect(gateway, host, game) as white:
        assert white.receive_json()["data"]["black_ms"] == initial
        now += timedelta(seconds=1)
        for attempt, reason in [
            (move("e2e5", 0), "ILLEGAL_MOVE"),
            (move("e2e4", 1), "STALE_VERSION"),
            ({**move("e2e4", 0), "white_ms": 999999}, "INVALID_MESSAGE"),
        ]:
            white.send_json(attempt)
            error = white.receive_json()
            assert error["data"]["code"] == reason and error["version"] == 0
        white.send_json(move("e2e4", 0))
        assert white.receive_json()["data"]["white_ms"] == initial - 1000 + increment
        white.send_json(move("e7e5", 1))
        assert white.receive_json()["data"]["code"] == "NOT_YOUR_TURN"
        now += timedelta(milliseconds=1250)
        white.send_json({"type": "ping", "data": {"client_ms": 345}})
        ping = white.receive_json()
        assert ping["type"] == "pong" and ping["version"] == 1
        assert ping["data"] == {
            "client_ms": 345,
            "black_ms": initial - 1250,
            "white_ms": initial - 1000 + increment,
        }


def test_session_and_seat_rechecked(match):
    gateway, host, guest = match
    game = start(host, guest)
    outsider = player(gateway.app, "Outsider")
    for client, origin in [
        (gateway, "http://testserver"),
        (host, "http://wrong.test"),
        (outsider, "http://testserver"),
    ]:
        with pytest.raises(WebSocketDisconnect), connect(gateway, client, game, origin):
            pytest.fail("Unauthorized handshake")
    with connect(gateway, host, game) as white:
        assert white.receive_json()["type"] == "snapshot"
        assert host.delete("session").status_code == 204
        white.send_json(move("e2e4", 0))
        with pytest.raises(WebSocketDisconnect) as lost:
            white.receive_json()
        assert lost.value.code == 4401
    with connect(gateway, guest, game) as black:
        assert black.receive_json()["version"] == 0


def test_flag_fall_is_final_with_no_move(match):
    gateway, host, guest = match
    now = datetime.now(UTC)
    gateway.app.state.now = lambda: now
    game = start(host, guest, "3+0")
    with connect(gateway, host, game) as white:
        assert white.receive_json()["version"] == 0
        now += timedelta(seconds=180)
        event = white.receive_json()
        assert event["type"] == "game.ended" and event["version"] == 1
        assert event["data"]["white_ms"] == 0 and event["data"]["black_ms"] == 180000
        assert event["data"]["termination"] == "timeout" and event["data"]["result"] == "0-1"
        white.send_json(move("e2e4", 1))
        assert white.receive_json()["data"]["code"] == "GAME_ENDED"
    with connect(gateway, guest, game) as black:
        state = black.receive_json()
        assert state["version"] == 1 and state["data"]["moves"] == []


@pytest.mark.parametrize(
    "line,last",
    [
        ("e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 d2d3 g8f6 e1g1", "O-O"),
        ("e2e4 a7a6 e4e5 d7d5 e5d6", "exd6"),
        ("a2a4 h7h5 a4a5 h5h4 a5a6 h4h3 a6b7 h3g2 b7a8n", "bxa8=N"),
        ("g1f3 g8f6 f3g1 f6g8 g1f3 g8f6 f3g1 f6g8", "Ng8"),
        ("f2f3 e7e5 g2g4 d8h4", "Qh4#"),
        ("e2e4 d7d5 f1b5", "Bb5+"),
    ],
)
def test_both_players_keep_the_same_line(match, line, last):
    gateway, host, guest = match
    game = start(host, guest)
    path = "games/" + game
    assert host.get(path + "/pgn").status_code == 404
    with connect(gateway, host, game) as white, connect(gateway, guest, game) as black:
        white.receive_json()
        black.receive_json()
        for version, uci in enumerate(line.split()):
            sender, receiver = (white, black) if version % 2 == 0 else (black, white)
            sender.send_json(move(uci, version))
            ack = sender.receive_json()
            peer = receiver.receive_json()
            assert ack["version"] == peer["version"] == version + 1
            assert ack["data"]["fen"] == peer["data"]["fen"]
            assert ack["data"]["moves"] == peer["data"]["moves"]
        assert ack["data"]["san"] == last
        if last == "Bb5+":
            black.send_json(move("a7a6", 3))
            assert black.receive_json()["data"]["code"] == "ILLEGAL_MOVE"
        if last in ("Qh4#", "Ng8"):
            result = "0-1" if last == "Qh4#" else "1/2-1/2"
            assert peer["type"] == "move.accepted" and peer["data"]["result"] == result
            for client in [sender, receiver]:
                final = client.receive_json()
                assert final["type"] == "game.ended" and final["version"] == ack["version"]
            for client, side in [(host, "white"), (guest, "black")]:
                assert client.get("rooms").json() == []
                saved = client.get("games?source=platform").json()["items"]
                assert (
                    len(saved) == 1 and saved[0]["side"] == side and saved[0]["counts_for_record"]
                )
                assert client.get(path).json()["positions"][-1]["fen"] == peer["data"]["fen"]
                assert result in client.get(path + "/pgn").text
            assert player(gateway.app, "Other").get(path).status_code == 404


def test_timeout_settles_even_without_any_connected_browser(match):
    gateway, host, guest = match
    now = datetime.now(UTC)
    gateway.app.state.now = lambda: now
    game = start(host, guest, "5+0")
    assert host.get("games?source=platform").json()["items"] == []
    now += timedelta(minutes=5)
    deadline = time.monotonic() + 4
    while not (result := guest.get("games?source=platform").json()["items"]):
        assert time.monotonic() < deadline, "timer did not settle the game"
        time.sleep(0.1)
    assert len(result) == 1 and result[0]["id"] == game
    assert result[0]["side"] == "black" and result[0]["result"] == "0-1"


def test_simultaneous_ready_and_two_tabs_submitting_the_same_move(match):
    gateway, host, guest = match
    now = datetime.now(UTC)
    gateway.app.state.now = lambda: now
    room = create(host, time_control="10+5")
    guest.post("rooms/join", json={"code": room["code"]})
    path = "rooms/" + room["id"]

    def ready(client):
        return client.put(path + "/ready", json={"ready": True}).json()["game_id"]

    with ThreadPoolExecutor(2) as pool:
        replies = list(pool.map(ready, [host, guest]))
    game = host.get(path).json()["game_id"]
    assert game and set(replies) == {None, game}
    with connect(gateway, host, game) as a, connect(gateway, host, game) as b:
        assert a.receive_json()["version"] == b.receive_json()["version"] == 0
        first = move("d2d4", 0)
        a.send_json(first)
        b.send_json(first)
        for tab in [a, b]:
            event = tab.receive_json()
            if "reply_to" not in event:
                event = tab.receive_json()
            assert event["reply_to"] == first["id"]
            assert event["version"] == 1 and event["data"]["white_ms"] == 605000
    with connect(gateway, guest, game) as black:
        assert black.receive_json()["data"]["ply"] == 1
        black.send_json({"type": "sync", "data": {"last_version": 0}})
        snapshot = black.receive_json()
        assert snapshot["type"] == "snapshot" and snapshot["data"]["turn"] == "black"
        assert snapshot["data"]["moves"] == [{"uci": "d2d4", "san": "d4"}]


def rematch(action, revision, version=1):
    return {
        "type": "rematch." + action,
        "id": str(uuid4()),
        "expected_version": version,
        "data": {"revision": revision},
    }


def test_rematch_requires_consent_swaps_colors_and_is_idempotent(match):
    gateway, host, guest = match
    now = datetime.now(UTC)
    gateway.app.state.now = lambda: now
    game = start(host, guest)
    with connect(gateway, host, game) as white:
        white.receive_json()
        white.send_json(rematch("offer", 0, 0))
        assert white.receive_json()["data"]["code"] == "GAME_NOT_FINISHED"
    now += timedelta(minutes=10)
    with connect(gateway, host, game) as white, connect(gateway, guest, game) as black:
        final = white.receive_json()
        assert final["data"]["result"] == "0-1" and final["version"] == 1
        assert black.receive_json()["data"]["rematch"]["status"] == "idle"
        offer = rematch("offer", 0)
        white.send_json(offer)
        pending = white.receive_json()
        assert pending["type"] == "rematch.changed" and pending["version"] == 1
        assert pending["data"] == black.receive_json()["data"]
        assert pending["data"]["rematch"]["offered_by"] == "white"
        white.send_json(offer)
        assert white.receive_json()["data"] == pending["data"]
        white.send_json(rematch("accept", 1))
        assert white.receive_json()["data"] == pending["data"]
        assert not host.get("rooms").json()
        accept = rematch("accept", 1)
        black.send_json(accept)
        accepted = black.receive_json()["data"]
        assert white.receive_json()["data"] == accepted
        assert accepted["rematch"]["status"] == "accepted"
        next_id = accepted["rematch"]["next_game_id"]
        assert next_id and next_id != game
        black.send_json(accept)
        assert black.receive_json()["data"] == accepted
    assert [r["game_id"] for r in guest.get("rooms").json()] == [next_id]
    for client, color in [(host, "black"), (guest, "white")]:
        with connect(gateway, client, next_id) as ws:
            initial = ws.receive_json()
            assert initial["version"] == 0
            data = initial["data"]
            assert data["color"] == color and data["turn"] == "white"
            assert data["white_ms"] == data["black_ms"] == 600000
            assert data["moves"] == [] and data["time_control"] == "10+5"
    with connect(gateway, host, game) as old:
        saved = old.receive_json()
        assert saved["version"] == 1 and saved["data"]["result"] == "0-1"
        assert saved["data"]["rematch"]["next_game_id"] == next_id


def test_rematch_decline_cancel_expiry_and_reconnect(match):
    gateway, host, guest = match
    now = datetime.now(UTC)
    gateway.app.state.now = lambda: now
    game = start(host, guest, "3+0")
    now += timedelta(seconds=180)

    def act(client, action, revision):
        with connect(gateway, client, game) as ws:
            snapshot = ws.receive_json()["data"]["rematch"]
            assert snapshot["revision"] >= revision
            ws.send_json(rematch(action, revision))
            return ws.receive_json()["data"]["rematch"]["status"]

    assert act(host, "offer", 0) == "pending"
    assert act(guest, "cancel", 1) == "pending"
    assert act(guest, "decline", 1) == "declined"
    assert act(guest, "offer", 2) == "pending"
    assert act(host, "accept", 1) == "pending"
    assert act(guest, "cancel", 3) == "cancelled"
    assert act(host, "offer", 4) == "pending"
    now += timedelta(seconds=60)
    assert act(guest, "accept", 5) == "expired"
    assert guest.get("rooms").json() == []
