from typing import Literal
from uuid import uuid4

from fastapi import APIRouter, FastAPI, Request
from fastapi.exceptions import RequestValidationError
from pydantic import BaseModel
from redis.exceptions import RedisError
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from starlette.exceptions import HTTPException
from starlette.responses import JSONResponse

from app.accounts import router as accounts
from app.board import router as board
from app.errors import ApiError, error_response, http_error, internal_error, validation_error
from app.game_socket import game_socket
from app.games import router as games
from app.imports import router as imports
from app.rooms import router as rooms
from app.services import lifespan
from app.session_socket import session_socket

PREFIX = "/api/v1"
router = APIRouter(prefix=PREFIX, responses={500: {"model": ApiError}})


async def request_id(request: Request, call_next):
    request.state.request_id = str(uuid4())
    response = await call_next(request)
    response.headers["X-Request-ID"] = request.state.request_id
    response.headers["Cache-Control"] = "no-store"
    return response


class Live(BaseModel):
    status: Literal["ok"] = "ok"


@router.get("/health/live", tags=["系统"], summary="检查 API 进程")
def live() -> Live:
    return Live()


class Ready(Live):
    checks: dict[str, Literal["ok"]]


@router.get(
    "/health",
    tags=["系统"],
    summary="检查数据库迁移与 Redis",
    response_model=Ready,
    responses={503: {"model": ApiError, "description": "依赖未就绪"}},
)
def health(request: Request) -> Ready | JSONResponse:
    checks = {"postgres": "error", "redis": "error"}
    try:
        with request.app.state.db.connect() as conn:
            revision = conn.execute(
                text("SELECT version_num FROM alembic_version")
            ).scalar_one_or_none()
            if revision and revision == request.app.state.schema_head:
                checks["postgres"] = "ok"
    except SQLAlchemyError:
        pass
    try:
        if request.app.state.cache.ping():
            checks["redis"] = "ok"
    except RedisError:
        pass

    if "error" in checks.values():
        return error_response(
            request, 503, "SERVICE_UNAVAILABLE", "部分服务暂不可用", details={"checks": checks}
        )
    return Ready(checks=checks)


def create_app() -> FastAPI:
    application = FastAPI(
        title="VantChess",
        lifespan=lifespan,
        version="0.1.0",
        openapi_url=f"{PREFIX}/openapi.json",
        docs_url=f"{PREFIX}/docs",
        redoc_url=None,
        swagger_ui_oauth2_redirect_url=None,
    )
    application.middleware("http")(request_id)
    application.add_exception_handler(HTTPException, http_error)
    application.add_exception_handler(RequestValidationError, validation_error)
    application.add_exception_handler(Exception, internal_error)
    application.include_router(router)
    application.include_router(accounts, prefix=PREFIX)
    application.include_router(board, prefix=PREFIX)
    application.include_router(imports, prefix=PREFIX)
    application.include_router(games, prefix=PREFIX)
    application.include_router(rooms, prefix=PREFIX)
    application.add_api_websocket_route("/ws/v1/session", session_socket)
    application.add_api_websocket_route("/ws/v1/games/{game_id}", game_socket)
    return application


app = create_app()
