"""Stateless standard chess practice. No game, player or clock is modified."""

import re
from collections import Counter
from typing import Annotated, Literal

import chess
from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, ConfigDict, Field
from starlette.responses import JSONResponse

from app.accounts import check_write
from app.errors import ApiError, RequestError, error_response

router = APIRouter(prefix="/board", tags=["棋盘"])


class ReplayInput(BaseModel):
    model_config = ConfigDict(extra="forbid", hide_input_in_errors=True)
    initial_fen: str = Field(default=chess.STARTING_FEN, max_length=128)
    moves: list[Annotated[str, Field(max_length=5)]] = Field(max_length=512)


class Position(BaseModel):
    ply: int
    fen: str
    turn: Literal["white", "black"]
    check: bool
    uci: str | None
    san: str | None
    legal_moves: list[str]
    result: Literal["*", "1-0", "0-1", "1/2-1/2"] = "*"
    termination: (
        Literal["checkmate", "stalemate", "insufficient_material", "threefold", "fifty_moves"]
        | None
    ) = None


def starting_board(fen: str) -> chess.Board:
    # Board() also accepts abbreviated FEN, variants and a zero fullmove number.
    if re.fullmatch(
        r"[prnbqkPRNBQK1-8/]+ [wb] (?:-|(?=[KQkq])K?Q?k?q?) (?:-|[a-h][36]) [0-9]+ [1-9][0-9]*",
        fen,
    ):
        try:
            board = chess.Board(fen)
        except ValueError:
            pass
        else:
            if board.is_valid():
                return board
    raise RequestError(422, "INVALID_FEN", "起始局面无效，请检查标准 FEN")


def position(
    board: chess.Board, seen: Counter[str], uci: str | None = None, san: str | None = None
) -> Position:
    # Repetition depends on legal en passant captures, not an uncapturable target.
    key = board.fen().rsplit(" ", 2)[0]
    seen[key] += 1
    node = Position(
        ply=len(board.move_stack),
        fen=board.fen(en_passant="fen"),
        turn="white" if board.turn else "black",
        check=board.is_check(),
        uci=uci,
        san=san,
        legal_moves=[move.uci() for move in board.legal_moves],
    )
    if not node.legal_moves:
        if node.check:
            node.termination = "checkmate"
            node.result = "0-1" if board.turn else "1-0"
            return node
        node.termination = "stalemate"
    elif board.is_insufficient_material():
        node.termination = "insufficient_material"
    elif seen[key] >= 3:
        node.termination = "threefold"
    elif board.halfmove_clock >= 100:
        node.termination = "fifty_moves"
    if node.termination:
        node.result = "1/2-1/2"
        node.legal_moves = []
    return node


@router.post(
    "/replay",
    summary="验证练习主线并返回每一步的局面",
    dependencies=[Depends(check_write)],
    response_model=list[Position],
    responses={403: {"model": ApiError}, 422: {"model": ApiError}},
)
def replay(request: Request, data: ReplayInput) -> list[Position] | JSONResponse:
    board = starting_board(data.initial_fen)
    seen: Counter[str] = Counter()
    nodes = [position(board, seen)]
    for ply, uci in enumerate(data.moves, 1):
        current = nodes[-1]
        if uci not in current.legal_moves:
            code, message = "ILLEGAL_MOVE", "该着法不合法"
            if current.termination:
                code, message = "GAME_ENDED", "棋局已经结束"
            elif current.check:
                message = "被将军时必须先解将"
            elif re.fullmatch("[a-h][1-8][a-h][1-8][qrbn]?", uci):
                color = board.color_at(chess.parse_square(uci[:2]))
                if color is not None and color != board.turn:
                    code = "NOT_YOUR_TURN"
                    message = "轮到白方行棋" if board.turn else "轮到黑方行棋"
                elif any(move.startswith(uci) for move in current.legal_moves):
                    message = "兵到达底线，请选择升变棋子"
            return error_response(
                request, 422, code, f"第 {ply} 步：{message}", details={"ply": ply}
            )
        san = board.san_and_push(chess.Move.from_uci(uci))
        nodes.append(position(board, seen, uci, san))
    return nodes
