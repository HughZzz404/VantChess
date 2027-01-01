from datetime import UTC, datetime, timedelta
from hashlib import sha256
from secrets import compare_digest, token_urlsafe
from typing import Annotated, Literal
from uuid import UUID

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError
from fastapi import APIRouter, Depends, Header, Query, Request, Response
from pydantic import BaseModel, ConfigDict, Field, StrictBool, StringConstraints
from sqlalchemy import delete, func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session
from starlette.requests import HTTPConnection

from app.errors import ApiError, RequestError
from app.models import LoginSession, User, UserPreferences

router = APIRouter(
    tags=["账号"], responses={status: {"model": ApiError} for status in (401, 403, 409, 422)}
)
COOKIE = "vc_session"
TTL = 7 * 24 * 3600
hasher = PasswordHasher()
dummy_hash = hasher.hash(token_urlsafe(32))


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", hide_input_in_errors=True)


Password = Annotated[str, Field(min_length=8, max_length=128, repr=False)]


class Credentials(Input):
    username: Annotated[
        str,
        StringConstraints(
            strip_whitespace=True, min_length=2, max_length=32, pattern=r"^[\p{L}\p{N}_-]+$"
        ),
    ]
    password: Password


class Profile(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    username: str
    display_name: str
    role: Literal["user", "admin"]


class Rename(Input):
    display_name: Annotated[
        str,
        StringConstraints(
            strip_whitespace=True, min_length=1, max_length=32, pattern=r"^[^\p{C}]+$"
        ),
    ]


class Preferences(Input):
    theme: Literal["dark", "light"] = "dark"
    allow_takeback: StrictBool = True
    board_flipped: StrictBool = False


class ChangePassword(Input):
    old_password: Password
    new_password: Password


class SessionInfo(BaseModel):
    csrf_token: str
    user: Profile | None


def database(request: Request):
    with Session(request.app.state.db, expire_on_commit=False) as db:
        yield db


Database = Annotated[Session, Depends(database)]


def same_origin(connection: HTTPConnection) -> bool:
    scheme = "https" if connection.url.scheme in {"https", "wss"} else "http"
    return connection.headers.get("origin") == f"{scheme}://{connection.url.netloc}"


def csrf_token(token: str) -> str:
    return sha256(f"csrf:{token}".encode()).hexdigest()


def check_write(request: Request):
    token = request.cookies.get(COOKIE)
    proof = request.headers.get("x-csrf-token", "").encode()
    if (
        not same_origin(request)
        or not token
        or not compare_digest(proof, csrf_token(token).encode())
    ):
        raise RequestError(403, "CSRF_FAILED", "页面已过期，请刷新后重试")


def issue_cookie(request: Request, response: Response) -> str:
    token = token_urlsafe(32)
    response.set_cookie(
        COOKIE,
        token,
        max_age=TTL,
        httponly=True,
        samesite="lax",
        secure=request.url.scheme == "https",
    )
    return token


def digest(token: str) -> bytes:
    return sha256(token.encode()).digest()


def lookup(db: Session, token: str | None, *, lock: bool = False) -> User | None:
    if not token:
        return None
    query = (
        select(User)
        .join(LoginSession)
        .where(
            LoginSession.token_digest == digest(token),
            LoginSession.expires_at > func.now(),
            User.status == "active",
        )
    )
    if lock:
        # Serialize account writes while allowing the other player to reference
        # this user via a foreign key during concurrent ready requests.
        query = query.with_for_update(key_share=True)
    return db.scalar(query)


def current_user(request: Request, db: Database) -> User:
    writing = request.method != "GET"
    user = lookup(db, request.cookies.get(COOKIE), lock=writing)
    if user is None:
        raise RequestError(401, "SESSION_REQUIRED", "请重新登录")
    if writing:
        check_write(request)
    return user


CurrentUser = Annotated[User, Depends(current_user)]


def require_admin(user: CurrentUser) -> None:
    if user.role != "admin":
        raise RequestError(403, "ADMIN_REQUIRED", "仅管理员可访问")


class AccountSummary(Profile):
    status: Literal["active", "disabled"]


class AccountList(BaseModel):
    items: list[AccountSummary]
    next_cursor: UUID | None


@router.get("/admin/users", dependencies=[Depends(require_admin)], summary="查看账号状态")
def list_accounts(
    db: Database, cursor: UUID | None = None, limit: Annotated[int, Query(ge=1, le=100)] = 20
) -> AccountList:
    query = select(User).order_by(User.id).limit(limit + 1)
    if cursor:
        query = query.where(User.id > cursor)
    rows = db.scalars(query).all()
    return AccountList(
        items=[AccountSummary.model_validate(user) for user in rows[:limit]],
        next_cursor=rows[limit - 1].id if len(rows) > limit else None,
    )


def matches(user: User | None, password: str) -> bool:
    try:
        return hasher.verify(user.password_hash if user else dummy_hash, password)
    except (VerificationError, InvalidHashError):
        return False


@router.get("/session", summary="读取登录状态及防跨站请求令牌")
def session(request: Request, response: Response, db: Database) -> SessionInfo:
    token = request.cookies.get(COOKIE)
    user = lookup(db, token)
    token = token or issue_cookie(request, response)
    return SessionInfo(
        csrf_token=csrf_token(token), user=Profile.model_validate(user) if user else None
    )


@router.post("/users", status_code=201, dependencies=[Depends(check_write)], summary="注册账号")
def register(
    request: Request,
    data: Credentials,
    db: Database,
    idempotency_key: Annotated[str | None, Header(min_length=1, max_length=128)] = None,
) -> Profile:
    token = request.cookies[COOKIE]
    if lookup(db, token):
        raise RequestError(409, "ALREADY_SIGNED_IN", "请先退出当前账号")
    key = digest(f"{token}:{idempotency_key}") if idempotency_key else None
    user = db.scalar(
        insert(User)
        .values(
            username=data.username,
            display_name=data.username,
            password_hash=hasher.hash(data.password),
            registration_digest=key,
        )
        .on_conflict_do_nothing()
        .returning(User)
    )
    if user is None:
        previous = db.scalar(select(User).where(User.registration_digest == key)) if key else None
        if previous is None:
            raise RequestError(409, "USERNAME_TAKEN", "用户名已被使用")
        if previous.username != data.username or not matches(previous, data.password):
            raise RequestError(409, "KEY_CONFLICT", "本次注册请求与上次提交不一致")
        return Profile.model_validate(previous)
    db.add(UserPreferences(user_id=user.id))
    db.commit()
    return Profile.model_validate(user)


@router.post("/session", status_code=201, dependencies=[Depends(check_write)], summary="登录")
def login(data: Credentials, db: Database, request: Request, response: Response) -> SessionInfo:
    old = request.cookies[COOKIE]
    user = db.scalar(
        select(User)
        .where(func.lower(func.btrim(User.username)) == func.lower(data.username))
        .with_for_update()
    )
    if not matches(user, data.password) or not user or user.status != "active":
        raise RequestError(401, "INVALID_CREDENTIALS", "用户名或密码错误，或账号不可用")
    now = datetime.now(UTC)
    db.execute(
        delete(LoginSession).where(
            (LoginSession.token_digest == digest(old)) | (LoginSession.expires_at <= now)
        )
    )
    token = issue_cookie(request, response)
    user.last_login_at = now
    user.registration_digest = None
    db.add(
        LoginSession(
            token_digest=digest(token), user_id=user.id, expires_at=now + timedelta(seconds=TTL)
        )
    )
    db.commit()
    return SessionInfo(csrf_token=csrf_token(token), user=Profile.model_validate(user))


@router.delete("/session", status_code=204, summary="退出当前会话")
def logout(request: Request, response: Response, db: Database, user: CurrentUser) -> None:
    db.execute(
        delete(LoginSession).where(LoginSession.token_digest == digest(request.cookies[COOKIE]))
    )
    db.commit()
    response.delete_cookie(COOKIE)


@router.get("/me", summary="查看个人资料")
def me(user: CurrentUser) -> Profile:
    return Profile.model_validate(user)


@router.patch("/me", summary="修改显示名")
def rename(data: Rename, user: CurrentUser, db: Database) -> Profile:
    user.display_name = data.display_name
    db.commit()
    return Profile.model_validate(user)


@router.put("/me/password", status_code=204, summary="修改密码并撤销所有登录")
def change_password(
    data: ChangePassword, user: CurrentUser, db: Database, response: Response
) -> None:
    if not matches(user, data.old_password):
        raise RequestError(403, "WRONG_PASSWORD", "当前密码不正确")
    if data.old_password == data.new_password:
        raise RequestError(422, "UNCHANGED_PASSWORD", "新密码不能与当前密码相同")
    user.password_hash = hasher.hash(data.new_password)
    db.execute(delete(LoginSession).where(LoginSession.user_id == user.id))
    db.commit()
    response.delete_cookie(COOKIE)


def preferences_for(db: Session, user: User) -> UserPreferences | None:
    return db.scalar(select(UserPreferences).where(UserPreferences.user_id == user.id))


@router.get("/me/preferences", summary="读取个人偏好")
def preferences(user: CurrentUser, db: Database) -> Preferences:
    row = preferences_for(db, user)
    return Preferences.model_validate(row, from_attributes=True) if row else Preferences()


@router.patch("/me/preferences", summary="更新个人偏好")
def update_preferences(data: Preferences, user: CurrentUser, db: Database) -> Preferences:
    if not data.model_fields_set:
        raise RequestError(422, "EMPTY_PREFERENCES", "请选择要更新的偏好")
    row = preferences_for(db, user) or UserPreferences(user_id=user.id)
    for key, value in data.model_dump(exclude_unset=True).items():
        setattr(row, key, value)
    db.add(row)
    db.commit()
    return Preferences.model_validate(row, from_attributes=True)
