"""Temporary, session-scoped previews and private game imports."""

from datetime import UTC, datetime
from typing import Annotated, Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, Header, Request
from pydantic import BaseModel, Field, TypeAdapter, ValidationError
from sqlalchemy import insert, select
from starlette.datastructures import UploadFile

from app.accounts import COOKIE, CurrentUser, Database, Input, check_write, digest, lookup
from app.errors import ApiError, RequestError
from app.models import Game, GameImport, GamePlayer, ImportReceipt, Move
from app.notation import Issue, Result, Score, parse_scores

router = APIRouter(
    tags=["棋谱"], responses={s: {"model": ApiError} for s in (401, 403, 404, 409, 413, 422, 429)}
)
BATCHES = TypeAdapter(list[Score])
LIFETIME = 1800
MAX_SIZE = 512 * 1024
Side = Literal["white", "black", "study"]


class TextInput(Input):
    pgn: str = ""
    initial_fen: str | None = None


async def read_input(request: Request) -> TextInput:
    check_write(request)
    if int(request.headers.get("content-length", 0)) > 2 * MAX_SIZE:
        raise RequestError(413, "TOO_LARGE", "请求过大，请拆分棋谱")
    try:
        if request.headers.get("content-type", "").startswith("multipart/form-data"):
            async with request.form(max_files=1, max_fields=1) as form:
                upload = form.get("file")
                if not isinstance(upload, UploadFile):
                    raise RequestError(422, "MISSING_FILE", "请选择 PGN 文件")
                data = TextInput(
                    pgn=(await upload.read(MAX_SIZE + 1)).decode("utf-8-sig"),
                    initial_fen=form.get("initial_fen"),
                )
        else:
            data = TextInput.model_validate_json(await request.body())
    except (ValidationError, UnicodeError):
        raise RequestError(422, "INVALID_INPUT", "请提供 UTF-8 棋谱文本或文件") from None
    if len(data.pgn.encode()) > MAX_SIZE:
        raise RequestError(413, "TOO_LARGE", "棋谱大小不能超过 512 KiB")
    if "\x00" in data.pgn:
        raise RequestError(422, "INVALID_INPUT", "棋谱不能含有空字符")
    return data


class PreviewItem(BaseModel):
    number: int
    status: Literal["ready", "invalid", "duplicate"]
    event: str
    white: str
    black: str
    result: Result
    initial_fen: str
    moves: list[str]
    error: Issue | None
    duplicate_of: int | None
    game_id: UUID | None


class Preview(BaseModel):
    batch_id: UUID
    items: list[PreviewItem]


def session_key(request: Request, owner: UUID | None) -> str:
    # A revoked login cookie must not recover its preview as a guest.
    token = digest(request.cookies.get(COOKIE, "")).hex()
    return f"imports:{owner or 'guest'}:{token}"


@router.post(
    "/imports/preview",
    summary="逐盘校验 PGN 或 FEN",
    openapi_extra={
        "requestBody": {
            "required": True,
            "content": {
                "application/json": {"schema": TextInput.model_json_schema()},
                "multipart/form-data": {
                    "schema": {
                        "type": "object",
                        "required": ["file"],
                        "properties": {
                            "file": {"type": "string", "format": "binary"},
                            "initial_fen": {"type": "string"},
                        },
                    }
                },
            },
        }
    },
)
def preview(
    request: Request, db: Database, data: Annotated[TextInput, Depends(read_input)]
) -> Preview:
    cache = request.app.state.cache
    user = lookup(db, request.cookies[COOKIE])
    key = session_key(request, user.id if user else None)
    if not user:
        counter = key + ":quota"
        with cache.pipeline() as pipe:
            count, _ = pipe.incr(counter).expire(counter, 3600, nx=True).execute()
        if count > request.app.state.guest_preview_limit:
            raise RequestError(429, "PREVIEW_LIMIT", "本小时游客预览次数已用完，请稍后再试或登录")
    scores = parse_scores(data.pgn, data.initial_fen)
    existing = known_games(db, user.id, scores) if user else {}
    batch = Preview(batch_id=uuid4(), items=[])
    seen: dict[str, int] = {}
    for number, score in enumerate(scores, 1):
        fingerprint = score.fingerprint
        previous = seen.get(fingerprint) if not score.error else None
        saved = existing.get(fingerprint) if not score.error else None
        headers = score.headers
        batch.items.append(
            PreviewItem(
                number=number,
                status="invalid" if score.error else "duplicate" if previous or saved else "ready",
                white=headers.get("White", "?"),
                black=headers.get("Black", "?"),
                event=headers.get("Event", "?"),
                result=score.result,
                initial_fen=score.initial_fen,
                moves=[step.uci for step in score.steps] if not score.error else [],
                error=score.error,
                duplicate_of=previous,
                game_id=saved,
            )
        )
        if not score.error:
            seen.setdefault(fingerprint, number)
    cache.setex(f"{key}:{batch.batch_id}", LIFETIME, BATCHES.dump_json(scores))
    return batch


def known_games(db: Database, owner: UUID, scores: list[Score]) -> dict[str, UUID]:
    query = select(GameImport.fingerprint, GameImport.game_id).where(
        GameImport.owner_id == owner,
        GameImport.fingerprint.in_([score.fingerprint for score in scores if not score.error]),
    )
    return dict(db.execute(query).all())


def read_batch(request: Request, batch_id: UUID, owner: UUID | None) -> list[Score]:
    raw = request.app.state.cache.get(f"{session_key(request, owner)}:{batch_id}")
    if raw is None:
        raise RequestError(404, "BATCH_NOT_FOUND", "预览不存在或已过期，请重新校验")
    return BATCHES.validate_json(raw)


class Selection(Input):
    number: int = Field(ge=1, strict=True)
    side: Side


class Confirm(Input):
    items: list[Selection] = Field(min_length=1, max_length=50)


class Outcome(BaseModel):
    number: int
    status: Literal["saved", "duplicate", "invalid"]
    game_id: UUID | None = None


class Receipt(BaseModel):
    items: list[Outcome]


def save_score(db: Database, owner: UUID, batch_id: UUID, score: Score, side: Side) -> UUID:
    try:
        date = datetime.strptime(score.headers.get("Date", ""), "%Y.%m.%d").replace(tzinfo=UTC)
    except ValueError:
        date = None
    game = Game(
        source="import",
        initial_fen=score.initial_fen,
        current_fen=score.steps[-1].fen_after if score.steps else score.initial_fen,
        status="unknown" if score.result == "*" else "finished",
        result=score.result,
        played_at=date,
        time_control=score.headers.get("TimeControl"),
    )
    db.add(game)
    db.flush()
    db.add(
        GameImport(
            game_id=game.id,
            owner_id=owner,
            side=side,
            batch_id=batch_id,
            raw_pgn=score.raw,
            headers=score.headers,
            fingerprint=score.fingerprint,
        )
    )
    for color in ("white", "black"):
        db.add(
            GamePlayer(
                game_id=game.id,
                color=color,
                user_id=owner if color == side else None,
                name_in_record=score.headers.get(color.title()),
            )
        )
    if score.steps:
        db.execute(
            insert(Move),
            [
                {"game_id": game.id, "ply": ply, **step.model_dump()}
                for ply, step in enumerate(score.steps, 1)
            ],
        )
    return game.id


@router.post("/imports/{batch_id}/confirm", status_code=201, summary="确认选中的棋谱和执棋归属")
def confirm(
    request: Request,
    batch_id: UUID,
    data: Confirm,
    db: Database,
    user: CurrentUser,
    idempotency_key: Annotated[str, Header(min_length=1, max_length=128)],
) -> Receipt:
    # CurrentUser locks this account for writes. Recheck both the receipt and
    # fingerprints under that lock, even for a preview created in another tab.
    key = digest(idempotency_key)
    params = digest(f"{batch_id}:{data.model_dump_json()}")
    receipt = db.scalar(
        select(ImportReceipt).where(
            ImportReceipt.owner_id == user.id, ImportReceipt.key_digest == key
        )
    )
    if receipt:
        if params != receipt.request_digest:
            raise RequestError(409, "KEY_CONFLICT", "本次导入与上次提交不一致")
        return Receipt.model_validate(receipt.response)

    scores = read_batch(request, batch_id, user.id)
    numbers = {item.number for item in data.items}
    if max(numbers) > len(scores) or len(numbers) != len(data.items):
        raise RequestError(422, "INVALID_SELECTION", "盘号不存在或重复")
    saved = known_games(db, user.id, scores)
    result = Receipt(items=[])
    for item in data.items:
        score = scores[item.number - 1]
        outcome = Outcome(number=item.number, status="invalid")
        if not score.error:
            fingerprint = score.fingerprint
            if fingerprint in saved:
                outcome.status = "duplicate"
            else:
                saved[fingerprint] = save_score(db, user.id, batch_id, score, item.side)
                outcome.status = "saved"
            outcome.game_id = saved[fingerprint]
        result.items.append(outcome)
    db.add(
        ImportReceipt(
            owner_id=user.id,
            key_digest=key,
            request_digest=params,
            response=result.model_dump(mode="json"),
        )
    )
    db.commit()
    return result
