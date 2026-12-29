from fastapi.exceptions import RequestValidationError
from pydantic import BaseModel
from starlette.exceptions import HTTPException
from starlette.requests import Request
from starlette.responses import JSONResponse


class ApiError(BaseModel):
    code: str
    message: str
    request_id: str
    details: dict | None = None


def error_response(
    request: Request, status: int, code: str, message: str, *, details=None, headers=None
) -> JSONResponse:
    request_id = request.state.request_id
    error = ApiError(code=code, message=message, request_id=request_id, details=details)
    return JSONResponse(
        status_code=status,
        content=error.model_dump(exclude_none=True),
        headers={**(headers or {}), "X-Request-ID": request_id},
    )


async def http_error(request: Request, exc: HTTPException) -> JSONResponse:
    messages = {
        404: ("NOT_FOUND", "资源不存在"),
        405: ("METHOD_NOT_ALLOWED", "请求方法不允许"),
    }
    code, message = messages.get(exc.status_code, ("HTTP_ERROR", "请求失败"))
    return error_response(request, exc.status_code, code, message, headers=exc.headers)


async def validation_error(request: Request, exc: RequestValidationError) -> JSONResponse:
    fields = [".".join(map(str, issue["loc"])) for issue in exc.errors()]
    return error_response(
        request, 422, "VALIDATION_ERROR", "请求参数有误", details={"fields": fields}
    )


async def internal_error(request: Request, exc: Exception) -> JSONResponse:
    return error_response(request, 500, "INTERNAL_ERROR", "服务器内部错误")
