import chess
import pytest
from fastapi.testclient import TestClient

from app.main import create_app

URL = "/api/v1/board/replay"


@pytest.fixture
def client(isolated_services):
    with TestClient(create_app()) as browser:
        token = browser.get("/api/v1/session").json()["csrf_token"]
        browser.headers.update({"Origin": "http://testserver", "X-CSRF-Token": token})
        yield browser


def line(client, moves="", fen=chess.STARTING_FEN):
    response = client.post(URL, json={"moves": moves.split(), "initial_fen": fen})
    assert response.status_code == 200, response.text
    return response.json()


def test_initial_position_and_repeat_requests(client):
    start = client.post(URL, json={"moves": []}).json()
    assert len(start) == 1
    assert start[0]["fen"] == chess.STARTING_FEN
    assert start[0]["ply"] == 0 and start[0]["san"] is None
    assert len(start[0]["legal_moves"]) == 20
    nodes = line(client, "e2e4 e7e5")
    assert nodes == line(client, "e2e4 e7e5")
    assert nodes[0] == start[0]
    assert [node["turn"] for node in nodes] == ["white", "black", "white"]
    assert [node["ply"] for node in nodes] == [0, 1, 2]
    assert [node["san"] for node in nodes] == [None, "e4", "e5"]


def test_castles_move_both_pieces_and_remove_rights(client):
    nodes = line(client, "e1g1 e8c8", "r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1")
    assert nodes[1]["san"] == "O-O"
    assert nodes[1]["fen"] == "r3k2r/8/8/8/8/8/8/R4RK1 b kq - 1 1"
    assert nodes[2]["san"] == "O-O-O"
    assert nodes[2]["fen"] == "2kr3r/8/8/8/8/8/8/R4RK1 w - - 2 2"


def test_en_passant_window_and_capture(client):
    start = "e2e4 a7a6 e4e5 d7d5"
    before, after = line(client, start + " e5d6")[-2:]
    assert "e5d6" in before["legal_moves"] and " d6 " in before["fen"]
    assert after["san"] == "exd6"
    assert after["fen"] == "rnbqkbnr/1pp1pppp/p2P4/8/8/8/PPPP1PPP/RNBQKBNR b KQkq - 0 3"
    assert "e5d6" not in line(client, start + " a2a3 a6a5")[-1]["legal_moves"]


@pytest.mark.parametrize("piece", "qrbn")
def test_capture_promotion_and_underpromotion(client, piece):
    nodes = line(client, f"b7a8{piece}", "r7/1P6/4k3/8/8/8/8/4K3 w - - 0 1")
    assert nodes[1]["san"] == f"bxa8={piece.upper()}"
    assert nodes[1]["fen"].startswith(piece.upper() + "7/8/")


def test_black_to_move_custom_start(client):
    nodes = line(client, "e8d7 e2e4", "4k3/8/8/8/8/8/4P3/4K3 b - - 0 17")
    assert nodes[1]["ply"] == 1 and nodes[1]["san"] == "Kd7"
    assert nodes[1]["fen"].endswith(" w - - 1 18")
    assert nodes[2]["turn"] == "black"


@pytest.mark.parametrize(
    ("moves", "fen", "code"),
    [
        ("e7e5", chess.STARTING_FEN, "NOT_YOUR_TURN"),
        ("e2e4 e7e4", chess.STARTING_FEN, "ILLEGAL_MOVE"),
        ("0000", chess.STARTING_FEN, "ILLEGAL_MOVE"),
        ("e1h1", "4k3/8/8/8/8/8/8/4K2R w K - 0 1", "ILLEGAL_MOVE"),
        ("e1g1", "4kr2/8/8/8/8/8/8/4K2R w K - 0 1", "ILLEGAL_MOVE"),
        ("e5d6", "4r1k1/8/8/3pP3/8/8/8/4K3 w - d6 0 1", "ILLEGAL_MOVE"),
        ("a7a8", "4k3/P7/8/8/8/8/8/4K3 w - - 0 1", "ILLEGAL_MOVE"),
        ("a2a3", "4r1k1/8/8/8/8/8/P7/4K3 w - - 0 1", "ILLEGAL_MOVE"),
        ("f2f3 e7e5 g2g4 d8h4 a2a3", chess.STARTING_FEN, "GAME_ENDED"),
    ],
)
def test_rejects_first_bad_ply(client, moves, fen, code):
    response = client.post(URL, json={"moves": moves.split(), "initial_fen": fen})
    assert response.status_code == 422
    assert response.json()["code"] == code
    assert response.json()["details"] == {"ply": len(moves.split())}
    assert response.json()["request_id"] == response.headers["x-request-id"]
    assert fen not in response.text and moves.split()[-1] not in response.text


def test_check_and_mate(client):
    check = line(client, "e2e4 d7d5 f1b5")[-1]
    assert check["check"] and check["san"] == "Bb5+"
    assert "c7c6" in check["legal_moves"] and "a7a6" not in check["legal_moves"]
    mate = line(client, "f2f3 e7e5 g2g4 d8h4")[-1]
    assert mate["check"] and mate["san"] == "Qh4#"
    assert mate["result"] == "0-1" and mate["termination"] == "checkmate"
    assert mate["legal_moves"] == []


def test_automatic_draw_counts_actual_positions(client):
    nodes = line(client, "e2e4 " + "g8f6 g1f3 f6g8 f3g1 " * 2)
    assert nodes[-2]["result"] == "*"
    assert nodes[-1]["termination"] == "threefold"
    assert nodes[-1]["result"] == "1/2-1/2" and nodes[-1]["legal_moves"] == []
    assert (
        line(client, "a1a2", "4k3/8/8/8/8/8/8/R3K3 w - - 99 50")[-1]["termination"] == "fifty_moves"
    )
    assert line(client, fen="7k/5Q2/6K1/8/8/8/8/8 b - - 0 1")[0]["termination"] == "stalemate"
    assert (
        line(client, fen="7k/8/6K1/8/8/8/8/8 b - - 0 1")[0]["termination"]
        == "insufficient_material"
    )


def test_frozen_pawns_require_both_kings_to_be_cut_off(client):
    start = "7k/8/8/p1p1p1p1/P1P1P3/6P1/8/K7 w - - 0 1"
    assert line(client, "g3g4", start)[-1]["termination"] == "dead_position"
    # An open h-file lets either king reach the other side of the wall.
    gap = "7k/8/8/p1p1p3/P1P1P3/8/8/K7 w - - 0 1"
    assert line(client, fen=gap)[0]["termination"] is None
    capture = "7k/8/8/ppp1p1p1/PPP1P1P1/8/8/K7 w - - 0 1"
    assert "a4b5" in line(client, fen=capture)[0]["legal_moves"]


def test_invalid_input_and_origin(client):
    for fen in ["8/8/8/8/8/8/8/8 w - - 0 1", "bad", "4k3/8/8/8/8/8/8/4K3 w K - 0 1"]:
        response = client.post(URL, json={"moves": [], "initial_fen": fen})
        assert response.status_code == 422 and response.json()["code"] == "INVALID_FEN"
    for payload in [{"moves": ["e2e4"] * 513}, {"moves": [], "turn": "black"}]:
        assert client.post(URL, json=payload).status_code == 422
    response = client.post(URL, json={"moves": []}, headers={"Origin": "https://other.test"})
    assert response.status_code == 403
    assert response.json()["code"] == "CSRF_FAILED"
