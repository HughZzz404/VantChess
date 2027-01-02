import os
import time
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack
from datetime import UTC, datetime, timedelta
from threading import Barrier
from uuid import UUID, uuid4

import chess
import pytest
from play_support import connect, move, start
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.adjudication import refuse
from app.models import Game, GameAction, GamePlayer, Move

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(os.getenv("VANTCHESS_INTEGRATION") != "1", reason="Needs isolated services"),
]


def request(kind, version, **data):
    return {"type": kind, "expected_version": version, "id": str(uuid4()), "data": data}


def reply(ws, command):
    ws.send_json(command)
    while True:
        event = ws.receive_json()
        if event.get("reply_to") == command["id"]:
            return event


class Match:
    def __init__(self, clients, stack):
        self.gateway, self.host, self.guest = clients
        self.stack = stack
        self.now = datetime(2027, 1, 2, tzinfo=UTC)
        self.gateway.app.state.now = lambda: self.now
        self.version = 0

    def start(self, control="10+5", fen=None):
        self.id = start(self.host, self.guest, control)
        self.fen = fen or chess.STARTING_FEN
        if fen:
            assert chess.Board(fen).is_valid()
            with Session(self.gateway.app.state.db) as db, db.begin():
                game = db.get(Game, UUID(self.id))
                game.current_fen = game.initial_fen = fen
        self.white = self.open(self.host)
        self.black = self.open(self.guest)
        self.presence(self.white, "black", True)
        return self

    def open(self, client):
        ws = self.stack.enter_context(connect(self.gateway, client, self.id))
        event = ws.receive_json()
        assert event["type"] == "snapshot" and event["version"] == self.version
        return ws

    def presence(self, ws, side, online):
        event = ws.receive_json()
        assert event["type"] == "presence.changed" and event["version"] == self.version
        info = event["data"]["presence"][side]
        assert info["online"] is online
        return info

    def advance(self, ms):
        self.now += timedelta(milliseconds=ms)

    def send(self, ws, kind, **data):
        return reply(ws, request(kind, self.version, **data))

    def both(self, ws, kind, event_type, **data):
        ack = self.send(ws, kind, **data)
        assert ack["type"] == event_type, ack
        other = self.black if ws is self.white else self.white
        event = other.receive_json()
        self.version += 1
        assert event["type"] == event_type
        assert ack["version"] == event["version"] == self.version
        assert {**ack["data"], "color": event["data"]["color"]} == event["data"]
        return ack["data"]

    def play(self, line):
        for uci in line.split():
            self.advance(1000)
            mover = self.white if chess.Board(self.fen).turn else self.black
            data = self.both(mover, "move", "move.accepted", uci=uci)
            self.fen = data["fen"]
        return data


@pytest.fixture
def live(match):
    with ExitStack() as stack:
        yield Match(match, stack)


@pytest.mark.parametrize("control,wait", [("5+0", 60), ("10+0", 120)])
def test_wait_boundaries_reconnect_and_second_disconnect(live, control, wait):
    m = live.start(control)
    m.play("e2e4 e7e5")
    stale = request("disconnect.claim", 2, result="win")
    m.white.close()
    info = m.presence(m.black, "white", False)
    assert info["claim_at_ms"] - info["offline_since_ms"] == wait * 1000
    m.advance(wait * 1000 - 1)
    assert reply(m.black, stale)["data"]["code"] == "CLAIM_UNAVAILABLE"
    m.advance(1)
    m.white = m.open(m.host)
    m.presence(m.black, "white", True)
    assert reply(m.black, stale)["data"]["code"] == "CLAIM_UNAVAILABLE"
    m.white.close()
    m.presence(m.black, "white", False)
    m.advance(wait * 1000)
    m.black.send_json({"type": "sync"})
    state = m.black.receive_json()["data"]
    assert state["status"] == "playing" and state["white_ms"] == (wait * 3 - 1) * 1000
    late = m.send(
        m.black, "disconnect.claim", result="win", offline_since_ms=info["offline_since_ms"]
    )
    assert late["data"]["code"] == "CLAIM_UNAVAILABLE"
    claim = request("disconnect.claim", 2, result="win")
    end = reply(m.black, claim)
    assert end["type"] == "game.ended" and end["version"] == 3
    assert end["data"]["result"] == "0-1" and end["data"]["termination"] == "disconnect"
    assert end["data"]["white_ms"] == state["white_ms"]
    m.advance(5000)
    assert reply(m.black, claim)["data"] == end["data"]
    m.version = 3
    again = m.open(m.host)
    assert m.send(again, "resign")["data"]["code"] == "GAME_ENDED"


def test_last_connection_only_explicit_leave_and_wrong_turn(live):
    m = live.start()
    m.play("e2e4 e7e5")
    extra = m.open(m.guest)
    assert m.send(extra, "leave")["type"] == "leaving"
    m.advance(11000)
    m.white.send_json({"type": "sync"})
    assert m.white.receive_json()["data"]["presence"]["black"]["online"]
    assert m.send(m.black, "leave")["type"] == "leaving"
    info = m.presence(m.white, "black", False)
    assert info["claim_at_ms"] - info["offline_since_ms"] == 10000
    m.advance(10000)
    assert m.send(m.white, "disconnect.claim", result="draw")["data"]["code"] == "CLAIM_UNAVAILABLE"
    assert m.send(m.white, "move", uci="g1f3")["version"] == 3
    m.version = 3
    end = m.send(m.white, "disconnect.claim", result="draw")
    assert end["type"] == "game.ended" and end["data"]["result"] == "1/2-1/2"


def test_flag_precedes_wait_and_voids_pending_takeback(live):
    m = live.start("3+0")
    m.advance(170000)
    assert m.play("e2e4 e7e5")["white_ms"] == 9000
    offer = m.both(m.white, "takeback.offer", "takeback.changed")["takeback"]
    m.white.close()
    info = m.presence(m.black, "white", False)
    assert info["claim_at_ms"] - info["offline_since_ms"] == 60000
    m.advance(9000)
    assert (
        m.send(m.black, "takeback.accept", offer_id=offer["offer_id"])["data"]["code"]
        == "GAME_ENDED"
    )
    m.black.send_json({"type": "sync"})
    final = m.black.receive_json()
    assert final["version"] == 4 and final["data"]["termination"] == "timeout"
    assert final["data"]["white_ms"] == 0 and final["data"]["takeback"] is None
    assert final["data"]["result"] == "0-1" and final["data"]["ply"] == 2
    m.advance(60000)
    assert m.send(m.black, "disconnect.claim", result="draw")["data"]["code"] == "GAME_ENDED"


def test_takeback_cooldown_caps_at_one_thousand_seconds():
    now = datetime.now(UTC)
    game = Game()
    player = GamePlayer(takeback_refusals=0)
    for seconds in (10, 40, 90, 160, 250, 360, 490, 640, 810, 1000, 1000):
        game.takeback_offer = {"offered_by": "white"}
        refuse(game, {"white": player}, now)
        assert player.retry_at == now + timedelta(seconds=seconds)
        now = player.retry_at
    assert player.takeback_refusals == 10


@pytest.mark.parametrize("control,wait", [("3+0", 30), ("10+5", 60), ("15+10", 60)])
def test_material_deficit_halves_wait(live, control, wait):
    m = live.start(control)
    m.play("e2e4 e7e5 d1h5 b8c6 h5e5 c6e5")
    m.white.close()
    info = m.presence(m.black, "white", False)
    assert info["claim_at_ms"] - info["offline_since_ms"] == wait * 1000


def test_socket_silence_expires_without_an_explicit_close(live, monkeypatch):
    m = live.start()
    monkeypatch.setattr("app.game_socket.HEARTBEAT_TIMEOUT", 1.0)
    m.white.send_json({"type": "sync"})
    m.white.receive_json()
    for _ in range(5):
        time.sleep(0.25)
        m.black.send_json({"type": "ping", "data": {"client_ms": 1}})
        event = m.black.receive_json()
        if event["type"] == "presence.changed":
            assert not event["data"]["presence"]["white"]["online"]
            return
    pytest.fail("silent player still online")


@pytest.mark.parametrize("ply", [0, 1])
def test_abort_never_counts_and_opening_cannot_be_claimed(live, ply):
    m = live.start()
    if ply:
        m.play("d2d4")
    offline, online = (m.black, m.white) if ply else (m.white, m.black)
    assert m.send(online, "takeback.offer")["data"]["code"] == "OPENING_INCOMPLETE"
    offline.close()
    m.presence(online, "black" if ply else "white", False)
    m.advance(130000)
    assert m.send(online, "disconnect.claim", result="win")["data"]["code"] == "CLAIM_UNAVAILABLE"
    end = m.send(online, "abort")["data"]
    assert (end["status"], end["result"], end["termination"]) == ("aborted", "*", "abort")
    for client in (m.host, m.guest):
        assert client.get("rooms").json() == []
        assert client.get("games").json()["items"] == []
        assert client.get("games/" + m.id).status_code == 404


@pytest.mark.parametrize("reply_move", [False, True])
def test_castling_rewind_restores_clocks_rights_and_export(live, reply_move):
    m = live.start()
    before = m.play("e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 d2d3 g8f6")
    castle = move("e1g1", 8)
    m.advance(1800)
    assert reply(m.white, castle)["data"]["white_ms"] == before["white_ms"] + 3200
    m.fen = m.black.receive_json()["data"]["fen"]
    m.version = 9
    if reply_move:
        m.play("d7d6")
    offer = m.both(m.white, "takeback.offer", "takeback.changed")["takeback"]
    assert offer["target_ply"] == 8
    assert [s["san"] for s in offer["withdraw"]] == (["O-O", "d6"] if reply_move else ["O-O"])
    m.advance(12000)
    restored = m.both(m.black, "takeback.accept", "snapshot", offer_id=offer["offer_id"])
    assert restored["fen"] == before["fen"] and restored["moves"] == before["moves"]
    assert restored["white_ms"] == before["white_ms"] - 1800
    assert restored["black_ms"] == before["black_ms"] and "e1g1" in restored["legal_moves"]
    assert restored["turn"] == "white" and restored["takeback"] is None
    assert reply(m.white, castle)["data"] == {**restored, "color": "white"}
    stale = reply(m.white, move("e1g1", 8))["data"]
    assert stale["code"] == "STALE_VERSION" and stale["sync_required"]
    for field in ("fen", "moves", "white_ms", "black_ms"):
        assert stale["current"][field] == restored[field]
    assert (
        reply(m.white, {**castle, "expected_version": m.version})["data"]["code"] == "ID_CONFLICT"
    )
    m.advance(800)
    new = m.both(m.white, "move", "move.accepted", uci="c2c3")
    assert new["white_ms"] == restored["white_ms"] + 4200
    assert m.send(m.white, "abort")["data"]["code"] == "ABORT_UNAVAILABLE"
    end = m.both(m.black, "resign", "game.ended")
    assert end["result"] == "1-0" and end["termination"] == "resign"
    for client in (m.host, m.guest):
        path = "games/" + m.id
        detail = client.get(path).json()
        assert detail["plies"] == 9 and detail["termination"] == "resign"
        assert detail["positions"][-1]["fen"] == new["fen"]
        pgn = client.get(path + "/pgn").text
        assert "O-O" not in pgn and "5. c3 1-0" in pgn
    with Session(m.gateway.app.state.db) as db:
        assert db.scalar(select(func.count()).where(~Move.active)) == 1 + reply_move


def test_fixed_target_after_own_move_and_disconnect_restores_en_passant(live):
    m = live.start()
    before = m.play("e2e4 a7a6 e4e5 d7d5")
    m.play("e5d6 c7d6")
    offer = m.both(m.white, "takeback.offer", "takeback.changed")["takeback"]
    m.play("g1f3")
    m.black.close()
    m.presence(m.white, "black", False)
    m.black = m.open(m.guest)
    assert m.white.receive_json()["data"]["takeback"]["target_ply"] == 4
    m.black.send_json({"type": "sync"})
    pending = m.black.receive_json()["data"]["takeback"]
    assert len(pending["withdraw"]) == 3 and pending["offer_id"] == offer["offer_id"]
    back = m.both(m.black, "takeback.accept", "snapshot", offer_id=offer["offer_id"])
    assert back["fen"] == before["fen"] and "e5d6" in back["legal_moves"]


def test_preferences_cooldowns_rejections_and_reset(live):
    m = live.start()
    m.play("e2e4 e7e5 g1f3")
    for client in (m.host, m.guest):
        assert client.patch("me/preferences", json={"allow_takeback": False}).status_code == 200
        assert m.send(m.white, "takeback.offer")["data"]["code"] == "TAKEBACK_DISABLED"
        client.patch("me/preferences", json={"allow_takeback": True})
    for action, delay in [("decline", 10), ("cancel", 40), ("move", 90)]:
        offer = m.both(m.white, "takeback.offer", "takeback.changed")["takeback"]
        ref = dict(offer_id=offer["offer_id"])
        assert m.send(m.white, "takeback.accept", **ref)["data"]["code"] == "NOT_AUTHORIZED"
        assert m.send(m.black, "takeback.offer")["data"]["code"] == "OFFER_PENDING"
        assert (
            m.send(m.black, "takeback.accept", offer_id=str(uuid4()))["data"]["code"]
            == "OFFER_EXPIRED"
        )
        if action == "move":
            assert m.send(m.black, "move", uci="b8b6")["data"]["code"] == "ILLEGAL_MOVE"
            data = m.play("b8c6")
        else:
            sender = m.white if action == "cancel" else m.black
            data = m.both(sender, "takeback." + action, "takeback.changed", **ref)
        assert data["takeback"] is None
        assert (
            data["presence"]["white"]["retry_at_ms"] == int(m.now.timestamp() * 1000) + delay * 1000
        )
        m.advance(delay * 1000 - 1)
        assert m.send(m.white, "takeback.offer")["data"]["code"] == "TAKEBACK_COOLDOWN"
        m.advance(1)
    offer = m.both(m.black, "takeback.offer", "takeback.changed")["takeback"]
    back = m.both(m.white, "takeback.accept", "snapshot", offer_id=offer["offer_id"])
    assert back["turn"] == "black" and all(
        p["retry_at_ms"] is None for p in back["presence"].values()
    )
    ref = m.both(m.white, "takeback.offer", "takeback.changed")["takeback"]["offer_id"]
    new = m.both(m.white, "takeback.cancel", "takeback.changed", offer_id=ref)
    assert new["presence"]["white"]["retry_at_ms"] == int(m.now.timestamp() * 1000) + 10000


def test_repetition_and_halfmove_history_omit_withdrawn_moves(live):
    m = live.start()
    m.play("g1f3 g8f6 f3g1 f6g8")
    ref = m.both(m.white, "takeback.offer", "takeback.changed")["takeback"]["offer_id"]
    back = m.both(m.black, "takeback.accept", "snapshot", offer_id=ref)
    assert back["fen"].endswith(" 2 2")
    m.fen = back["fen"]
    assert m.play("f3g1 f6g8")["status"] == "playing"
    assert m.play("g1f3 g8f6 f3g1 f6g8")["termination"] == "threefold"


def test_draw_lifecycle_duplicates_and_frozen_time(live):
    m = live.start()
    m.play("d2d4 d7d5")
    first = request("draw.offer", 2)
    offer = reply(m.white, first)["data"]["draw"]
    assert m.black.receive_json()["data"]["draw"] == offer
    m.version = 3
    assert reply(m.white, first)["data"]["draw"] == offer
    assert reply(m.white, {**first, "type": "abort"})["data"]["code"] == "ID_CONFLICT"
    m.both(m.black, "draw.decline", "draw.changed", offer_id=offer["offer_id"])
    new = m.both(m.black, "draw.offer", "draw.changed")["draw"]
    assert (
        m.send(m.white, "draw.accept", offer_id=offer["offer_id"])["data"]["code"]
        == "OFFER_EXPIRED"
    )
    m.advance(3000)
    end = m.both(m.white, "draw.accept", "game.ended", offer_id=new["offer_id"])
    assert (end["result"], end["termination"], end["draw"]) == ("1/2-1/2", "agreement", None)
    assert end["white_ms"] == 601000 and end["black_ms"] == 604000
    m.advance(60000)
    m.black.send_json({"type": "sync"})
    assert m.black.receive_json()["data"]["white_ms"] == 601000


def test_simultaneous_terminal_commands_produce_one_result(live):
    m = live.start()
    m.play("e2e4 c7c5")
    draw = m.both(m.white, "draw.offer", "draw.changed")["draw"]
    barrier = Barrier(2)

    def submit(pair):
        ws, cmd = pair
        barrier.wait()
        return reply(ws, cmd)

    with ThreadPoolExecutor(2) as pool:
        outcomes = list(
            pool.map(
                submit,
                [
                    (m.black, request("draw.accept", 3, offer_id=draw["offer_id"])),
                    (m.white, request("resign", 3)),
                ],
            )
        )
    winner, loser = sorted(outcomes, key=lambda x: x["type"] == "error")
    assert winner["type"] == "game.ended" and loser["data"]["code"] == "GAME_ENDED"
    assert winner["version"] == loser["version"] == 4
    for client in (m.host, m.guest):
        records = client.get("games").json()["items"]
        assert len(records) == 1 and records[0]["result"] == winner["data"]["result"]
    with Session(m.gateway.app.state.db) as db:
        assert db.scalar(select(func.count()).select_from(GameAction)) == 2


@pytest.mark.parametrize(
    "fen,uci,reason",
    [
        ("k7/8/1QK5/8/8/8/8/8 w - - 0 1", "b6c7", "stalemate"),
        ("7k/8/8/8/8/8/3b4/3K4 w - - 0 1", "d1d2", "insufficient_material"),
        ("7k/8/8/p1p1p1p1/P1P1P3/6P1/8/K7 w - - 0 1", "g3g4", "dead_position"),
        ("7k/8/8/8/8/8/5R2/3K4 w - - 99 51", "f2e2", "fifty_moves"),
    ],
)
def test_automatic_draw_finishes_once(live, fen, uci, reason):
    m = live.start(fen=fen)
    data = m.play(uci)
    assert data["result"] == "1/2-1/2" and data["termination"] == reason
    for ws in (m.white, m.black):
        end = ws.receive_json()
        assert end["type"] == "game.ended" and end["version"] == 1
        assert m.send(ws, "resign")["data"]["code"] == "GAME_ENDED"


@pytest.mark.parametrize("wait,reason", [(60, "disconnect"), (179, "timeout")])
def test_claimant_cannot_mate_or_clock_expires_first(live, wait, reason):
    m = live.start("3+0", "7k/8/8/8/8/8/5R2/3K4 w - - 0 1")
    m.play("f2e2 h8g8")
    m.white.close()
    m.presence(m.black, "white", False)
    m.advance(wait * 1000)
    event = m.send(m.black, "disconnect.claim", result="win")
    if reason == "timeout":
        assert event["data"]["code"] == "GAME_ENDED"
    m.black.send_json({"type": "sync"})
    end = m.black.receive_json()
    if end["type"] == "game.ended":
        end = m.black.receive_json()
    assert end["version"] == 3 and end["data"]["termination"] == reason
    assert end["data"]["result"] == "1/2-1/2"
