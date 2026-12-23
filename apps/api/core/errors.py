"""One error format for every response: {"code", "message", "details"}."""

from http import HTTPStatus

from django_bolt.error_handlers import BoltError
from django_bolt.exceptions import HTTPException
from django_bolt.responses import Response

JsonValue = str | int | float | bool | None | list["JsonValue"] | dict[str, "JsonValue"]


class ApiError(HTTPException):
    """Raise this for a business rule error. `code` is a stable name the apps translate."""

    def __init__(self, status: int, code: str, message: str, details: JsonValue = None) -> None:
        super().__init__(status_code=status, detail={"code": code, "message": message, "details": details})
        self.code = code
        self.details = details


def _phrase(status: int) -> str:
    try:
        return HTTPStatus(status).phrase
    except ValueError:
        return "Error"


def format_error(error: BoltError, request: object) -> Response:
    detail = error.detail
    if isinstance(detail, dict) and "code" in detail:
        body: dict[str, object] = {
            "code": detail.get("code"),
            "message": detail.get("message") or _phrase(error.status),
            "details": detail.get("details"),
        }
    else:
        message = detail if isinstance(detail, str) and detail else _phrase(error.status)
        details: object = None
        if error.errors:
            details = {"fields": error.errors}
        elif isinstance(detail, (dict, list)):
            details = detail
        elif error.extra:
            details = error.extra
        body = {"code": error.kind, "message": message, "details": details}
    return Response(body, status_code=error.status)
