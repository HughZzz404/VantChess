import os
from uuid import uuid4

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient

from app.config import BACKEND_ROOT
from app.main import create_app

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(os.getenv("VANTCHESS_INTEGRATION") != "1", reason="Needs isolated services"),
]

MATE = '[Event "Mate in two moves"]\n[Result "0-1"]\n\n1. f3 e5 2. g4 Qh4# 0-1'
FEN = "4k3/8/8/8/8/8/4P3/4K3 b - - 0 17"
CUSTOM = (
    f'[Event "Custom position"]\n[SetUp "1"]\n[FEN "{FEN}"]\n[Result "*"]\n\n17... Kd7 18. e4 *'
)
MIXED = "\n\n".join([MATE, MATE.replace("Qh4#", "Qh9"), MATE.replace("f3", "f3! {note}"), CUSTOM])


def start(client, name=None):
    client.cookies.clear()
    client.headers["Origin"] = "http://testserver"
    client.headers["X-CSRF-Token"] = client.get("session").json()["csrf_token"]
    if name:
        data = {"username": name, "password": str(uuid4())}
        assert client.post("users", json=data).status_code == 201
        client.headers["X-CSRF-Token"] = client.post("session", json=data).json()["csrf_token"]


@pytest.fixture
def client(empty_database, monkeypatch):
    monkeypatch.setenv("GUEST_PREVIEW_LIMIT", "10")
    command.upgrade(Config(BACKEND_ROOT / "alembic.ini"), "head")
    with TestClient(create_app(), base_url="http://testserver/api/v1/") as browser:
        start(browser)
        yield browser


def preview(client, pgn):
    response = client.post("imports/preview", json={"pgn": pgn})
    assert response.status_code == 200, response.text
    return response.json()


def test_mixed_batch_locates_bad_move_and_keeps_black_first_game(client):
    items = preview(client, MIXED)["items"]
    assert [row["status"] for row in items] == ["ready", "invalid", "duplicate", "ready"]
    assert items[0]["result"] == "0-1"
    assert items[0]["moves"] == ["f2f3", "e7e5", "g2g4", "d8h4"]
    assert items[1]["error"]["line"] == 9
    assert items[1]["error"]["ply"] == 4
    assert items[2]["duplicate_of"] == 1
    assert items[3]["initial_fen"] == FEN
    assert items[3]["result"] == "*"
    assert items[3]["moves"] == ["e8d7", "e2e4"]


def confirm(client, batch, *sides, key=None):
    return client.post(
        f"imports/{batch}/confirm",
        headers={"Idempotency-Key": key or str(uuid4())},
        json={"items": [{"number": i, "side": side} for i, side in enumerate(sides, 1) if side]},
    )


def test_confirm_selected_games_retry_and_check_ownership(client):
    start(client, "Alice")
    batch = preview(client, MIXED)["batch_id"]
    sides = ("black", "white", "study", "white")
    saved = confirm(client, batch, *sides, key="first")
    assert saved.status_code == 201, saved.text
    items = saved.json()["items"]
    assert [item["status"] for item in items] == ["saved", "invalid", "duplicate", "saved"]
    assert items[2]["game_id"] == items[0]["game_id"]
    assert confirm(client, batch, *sides, key="first").json() == saved.json()
    assert confirm(client, batch, "white", key="first").status_code == 409
    assert confirm(client, batch, "white").json()["items"][0]["status"] == "duplicate"
    assert preview(client, MATE)["items"][0]["game_id"] == items[0]["game_id"]
    assert len(client.get("games").json()["items"]) == 2
    personal = client.get("games?side=black").json()["items"]
    assert len(personal) == 1 and personal[0]["counts_for_record"]
    game = "games/" + items[3]["game_id"]
    detail = client.get(game).json()
    assert detail["side"] == "white" and not detail["counts_for_record"]
    assert detail["initial_fen"] == FEN
    assert [step["san"] for step in detail["positions"]] == [None, "Kd7", "e4"]
    assert detail["positions"][1]["turn"] == "white"
    start(client, "Bob")
    assert client.get(game).status_code == client.get(game + "/pgn").status_code == 404
    assert confirm(client, batch, "white").status_code == 404
    assert client.get("games").json()["items"] == []
    assert preview(client, MATE)["items"][0]["status"] == "ready"


@pytest.mark.parametrize(
    ("pgn", "result", "moves"),
    [
        (MATE, "0-1", ["f2f3", "e7e5", "g2g4", "d8h4"]),
        (CUSTOM, "*", ["e8d7", "e2e4"]),
        (
            '[White "白方"]\n[Black "Guest"]\n\n1.e4 $1 (1.d4 d5) e5 {note} 2.Nf3 1/2-1/2',
            "1/2-1/2",
            ["e2e4", "e7e5", "g1f3"],
        ),
    ],
)
def test_file_export_and_read_back_standard_main_line(client, pgn, result, moves):
    import io

    import chess.pgn

    start(client, "Recorder")
    upload = client.post("imports/preview", files={"file": ("scores.pgn", pgn.encode("utf-8-sig"))})
    assert upload.status_code == 200
    batch = upload.json()
    saved = confirm(client, batch["batch_id"], "study").json()["items"][0]
    game = "games/" + saved["game_id"]
    assert not client.get(game).json()["counts_for_record"]
    download = client.get(game + "/pgn")
    assert download.status_code == 200
    assert "attachment" in download.headers["content-disposition"]
    assert "note" not in download.text and "(" not in download.text
    reloaded = chess.pgn.read_game(io.StringIO(download.text))
    assert not reloaded.errors
    assert reloaded.headers["Result"] == result
    assert reloaded.board().fen(en_passant="fen") == batch["items"][0]["initial_fen"]
    assert [move.uci() for move in reloaded.mainline_moves()] == moves
    again = preview(client, download.text)["items"][0]
    assert again["status"] == "duplicate" and again["game_id"] == saved["game_id"]


def test_temporary_replay_uses_only_issuing_session_and_cannot_be_saved(client):
    batch = preview(client, CUSTOM)["batch_id"]
    path = f"imports/{batch}/1"
    assert client.get(path).json()[1]["san"] == "Kd7"
    assert confirm(client, batch, "white").status_code == 401
    assert client.get("games").status_code == 401
    start(client)
    assert client.get(path).status_code == 404
    start(client, "NewUser")
    assert client.get("games").json()["items"] == []
    assert confirm(client, batch, "white").status_code == 404


def test_preview_limits_and_origin(client):
    assert (
        client.post(
            "imports/preview", json={"pgn": MATE}, headers={"Origin": "https://other.test"}
        ).status_code
        == 403
    )
    assert (
        client.post("imports/preview", files={"file": ("bad.pgn", b"\xff\xff")}).status_code == 422
    )
    assert client.post("imports/preview", json={"pgn": "a" * (512 * 1024 + 1)}).status_code == 413
    assert client.post("imports/preview", json={"pgn": ""}).status_code == 422
    assert client.post("imports/preview", json={"pgn": "1. e4 *\n\n" * 51}).status_code == 422
    start(client)
    for _ in range(10):
        preview(client, MATE)
    assert client.post("imports/preview", json={"pgn": MATE}).status_code == 429


def test_fen_only_and_fen_with_moves_are_distinct_and_round_trip(client):
    start(client, "Study")
    for pgn, moves in [("", []), ("17... Kd7 *", ["e8d7"])]:
        payload = {"initial_fen": FEN, "pgn": pgn}
        batch = client.post("imports/preview", json=payload).json()
        assert batch["items"][0]["status"] == "ready"
        assert batch["items"][0]["moves"] == moves
        game_id = confirm(client, batch["batch_id"], "study").json()["items"][0]["game_id"]
        exported = client.get(f"games/{game_id}/pgn").text
        again = preview(client, exported)["items"][0]
        assert (
            again["game_id"] == game_id and again["initial_fen"] == FEN and again["moves"] == moves
        )


def test_different_players_and_dates_are_not_merged_and_cursor_is_stable(client):
    start(client, "Player")
    one = '[Date "2024.04.16"]\n[White "A"]\n[TimeControl "300"]\n\n1. e4 c5 1-0'
    text = "\n\n".join([one, one.replace('"A"', '"B"'), one.replace("2024", "2025")])
    batch = preview(client, text)
    assert [row["status"] for row in batch["items"]] == ["ready"] * 3
    saved = confirm(client, batch["batch_id"], "white", "black", "study").json()["items"]
    page = client.get("games?limit=2").json()
    rest = client.get("games", params={"cursor": page["next_cursor"]}).json()
    assert rest["next_cursor"] is None
    assert {g["id"] for g in page["items"] + rest["items"]} == {g["game_id"] for g in saved}
    filtered = client.get("games?from=2024-04-16&to=2024-04-16&time_control=300&result=1-0")
    assert len(filtered.json()["items"]) == 2
    assert not client.get("games?result=*").json()["items"]


def test_stale_preview_cannot_overwrite_saved_ownership_and_revocation_ends_replay(client):
    start(client, "Owner")
    first = preview(client, MATE)["batch_id"]
    second = preview(client, MATE)["batch_id"]
    game_id = confirm(client, first, "study").json()["items"][0]["game_id"]
    item = confirm(client, second, "white").json()["items"][0]
    assert item["status"] == "duplicate" and item["game_id"] == game_id
    assert client.get(f"games/{game_id}").json()["side"] == "study"
    assert len(client.get("games").json()["items"]) == 1
    old = client.cookies["vc_session"]
    assert client.delete("session").status_code == 204
    client.cookies.set("vc_session", old)
    assert client.get(f"imports/{second}/1").status_code == 404
    assert client.get(f"games/{game_id}").status_code == 401
