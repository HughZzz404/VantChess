import chess
import pytest

from app.notation import parse_scores


@pytest.mark.parametrize(
    ("bad", "line", "ply"),
    [
        ("1. e4 e5 2. Bh6 *", 1, 3),
        ("1.e4 e5\n2. Nonsense Nc6 *", 2, 3),
        ("1. f3 e5 2. g4 Qh4# 3. a3 0-1", 1, 5),
        ("1. e4 -- 2. d4 *", 1, 2),
        ('[Event "Bad"]\n[FEN "8/8/8/8/8/8/8/8 w - - 0 1"]\n\n*', 2, None),
        ('[SetUp "1"]\n\n1. e4 *', 1, None),
        ('[Result "0-1"]\n\n1. e4 1-0', 3, None),
        ('[Variant "Crazyhouse"]\n\n1. e4 *', 1, None),
        ('[Event "Mistake"]\n\n1. e4 {missing end', 3, None),
        ("1. e4 (1. d4", 1, None),
        ("1. e4# e5 *", 1, 1),
    ],
)
def test_invalid_record_does_not_hide_next_game(bad, line, ply):
    games = parse_scores(bad + '\n\n[Event "Other"]\n\n1. d4 d5 *')
    assert len(games) == 2
    assert games[0].error is not None
    assert (games[0].error.line, games[0].error.ply) == (line, ply)
    assert not games[1].error
    assert [step.san for step in games[1].steps] == ["d4", "d5"]


def test_annotated_games_and_plain_movetext_preserve_special_moves():
    text = """1.e4 {start

more} a6 2.e5 (2.Nf3 d5 (2... Nc6)) d5 ; note
3.exd6!? $2 *

1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. d3 Nf6 5. O-O *

[SetUp "1"]
[FEN "r3k3/1P6/8/8/8/8/8/4K3 w - - 0 1"]

1.bxa8=N *"""
    scores = parse_scores(text)
    assert all(not game.error for game in scores)
    assert [game.steps[-1].uci for game in scores] == ["e5d6", "e1g1", "b7a8n"]
    assert [game.steps[-1].san for game in scores] == ["exd6", "O-O", "bxa8=N"]
    assert all(chess.Board(game.steps[-1].fen_after).is_valid() for game in scores)


def test_separate_header_only_fen_from_the_next_record():
    text = '[FEN "invalid"]\n\n[Event "Later"]\n\n1. e4 *'
    invalid, valid = parse_scores(text)
    assert invalid.error and invalid.error.line == 1
    assert not valid.error
