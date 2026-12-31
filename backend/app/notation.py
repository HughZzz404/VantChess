"""Read standard chess main lines without silently dropping unknown PGN tokens."""

import json
import re
from collections.abc import Iterator
from hashlib import sha256
from typing import Literal

import chess
from pydantic import BaseModel

from app.board import starting_board
from app.errors import RequestError

Result = Literal["1-0", "0-1", "1/2-1/2", "*"]
RESULTS = ("1-0", "0-1", "1/2-1/2", "*")
TAG = re.compile(r'\[([A-Za-z0-9][\w+#=:-]*)\s+"((?:[^"\\]|\\["\\])*)"\s*\]')
TOKEN = re.compile(r"\d+\.{1,3}|\.{3}|\$\d+|[!?]+|[(){};]|[^\s(){};!?$]+|\$")


class Issue(BaseModel):
    line: int
    ply: int | None = None
    message: str


class Step(BaseModel):
    uci: str
    san: str
    fen_after: str


class Score(BaseModel):
    raw: str
    headers: dict[str, str] = {}
    initial_fen: str = chess.STARTING_FEN
    steps: list[Step] = []
    result: Result = "*"
    error: Issue | None = None

    @property
    def fingerprint(self) -> str:
        # Distinct players or dates can share the same short main line.
        tags = (
            "Event",
            "Site",
            "Date",
            "Round",
            "White",
            "Black",
            "TimeControl",
            "UTCDate",
            "UTCTime",
        )
        identity = [self.headers.get(k, "????.??.??" if k == "Date" else "?") for k in tags]
        key = json.dumps(
            [identity, self.initial_fen, [step.uci for step in self.steps], self.result]
        )
        return sha256(key.encode()).hexdigest()


def records(text: str) -> Iterator[tuple[int, str]]:
    """Split at game boundaries, including headerless games and multiline comments."""
    block: list[str] = []
    first = 1
    moves = comment = False
    for line_no, line in enumerate(text.splitlines(keepends=True), 1):
        stripped = line.strip()
        header = stripped.startswith("[")
        # Recover at a fresh tag section even if the preceding score has
        # no movetext or its last comment was never closed.
        new_section = header and block and not block[-1].strip() and TAG.fullmatch(stripped)
        if new_section or (moves and not comment and (header or not stripped)):
            yield first, "".join(block)
            block, moves, comment = [], False, False
        if not block:
            if not stripped or stripped.startswith(("%", ";")):
                continue
            first = line_no
        block.append(line)
        if not stripped or stripped.startswith(("%", ";")) or (header and not comment):
            continue
        moves = True
        for symbol in re.findall(r"[{};]", line):
            if symbol == ";" and not comment:
                break
            if symbol != ";":
                comment = symbol == "{"
    if block:
        yield first, "".join(block)


def parse_record(first: int, raw: str, initial_fen: str | None) -> Score:
    score = Score(raw=raw)
    headers = score.headers
    board = None
    depth = 0
    comment = False
    marker = None
    opening_line = fen_line = line_no = first

    def fail(message: str, ply: int | None = None, line: int | None = None) -> Score:
        score.error = Issue(line=line or line_no, ply=ply, message=message)
        return score

    lines = raw.splitlines()
    for line_no, line in enumerate(lines + [""], first):
        stripped = line.strip()
        if not comment and stripped.startswith(("%", ";")):
            continue
        if board is None and stripped.startswith("["):
            tag = TAG.fullmatch(stripped)
            if not tag or tag[1] in headers:
                return fail("标签格式错误或重复")
            name, value = tag.groups()
            headers[name] = re.sub(r'\\(["\\])', r"\1", value)
            if name == "FEN":
                fen_line = line_no
            if name == "Result" and value not in RESULTS:
                return fail("赛果标记无效")
            if name == "SetUp" and value not in ("0", "1"):
                return fail("SetUp 应为 0 或 1")
            if name == "Variant" and value.lower() not in ("standard", "chess", "normal"):
                return fail("目前仅支持标准国际象棋")
            continue
        if board is None and not stripped and line_no < first + len(lines):
            continue
        if board is None:
            if headers.get("SetUp") == "1" and "FEN" not in headers:
                return fail("缺少 FEN 起始局面", line=first)
            if "FEN" in headers and (headers.get("SetUp") == "0" or initial_fen is not None):
                return fail("起始局面设置冲突", line=fen_line)
            fen = headers.get("FEN", initial_fen if initial_fen is not None else chess.STARTING_FEN)
            if len(fen) > 128:
                return fail("起始局面过长", line=fen_line)
            try:
                board = starting_board(fen)
            except RequestError:
                return fail("起始局面无效，请检查标准 FEN", line=fen_line)
            score.initial_fen = board.fen(en_passant="fen")

        # chess.pgn.read_game tolerates unrecognized text. Consume every token so
        # a typo cannot turn into a shorter but apparently valid saved game.
        for match in TOKEN.finditer(line):
            token = match[0]
            if comment:
                comment = token != "}"
            elif token == "{":
                if not depth:
                    opening_line = line_no
                comment = True
            elif token == ";":
                break
            elif token == "(":
                if not depth:
                    opening_line = line_no
                depth += 1
            elif token == ")" and depth:
                depth -= 1
            elif depth:
                continue
            elif token in RESULTS and marker is None:
                if headers.get("Result", token) != token:
                    return fail("正文与 Result 标签的赛果不一致")
                marker = token
            elif marker:
                return fail("赛果后仍有内容，请分隔棋局", len(score.steps) + 1)
            elif token.endswith(".") and re.fullmatch(r"\d+\.{1,3}|\.{3}", token):
                continue
            elif token.startswith(("!", "?")) or (token.startswith("$") and len(token) > 1):
                continue
            else:
                ply = len(score.steps) + 1
                if ply > 512:
                    return fail("单盘最多支持 512 步", ply)
                try:
                    move = board.parse_san(token)
                except ValueError:
                    return fail("着法不合法或记法有误", ply)
                if not move:
                    return fail("不允许空着", ply)
                san = board.san_and_push(move)
                if token.endswith("#") and not san.endswith("#"):
                    return fail("将死标记与局面不符", ply)
                if token.endswith("+") and not board.is_check():
                    return fail("将军标记与局面不符", ply)
                score.steps.append(
                    Step(uci=move.uci(), san=san, fen_after=board.fen(en_passant="fen"))
                )

    if comment or depth:
        return fail("注释或变化未闭合", line=opening_line)
    if not score.steps and "FEN" not in headers and initial_fen is None and not marker:
        return fail("未找到有效着法或局面", line=first)
    score.result = marker or headers.get("Result", "*")
    if score.result != "*" and board.is_checkmate() and board.result() != score.result:
        return fail("赛果与将死局面不一致", line=max(first, line_no - 1))
    return score


def parse_scores(pgn: str, initial_fen: str | None = None) -> list[Score]:
    games = []
    for first, raw in records(pgn.lstrip("\ufeff")):
        if len(games) >= 50:
            raise RequestError(422, "TOO_MANY_GAMES", "一次最多导入 50 盘")
        games.append(parse_record(first, raw, initial_fen))
    if not games:
        if initial_fen is None or pgn.strip():
            raise RequestError(422, "EMPTY_PGN", "请提供 PGN 棋谱或 FEN 起始局面")
        games.append(parse_record(1, "", initial_fen))
    return games
