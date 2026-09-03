from __future__ import annotations

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from sqlalchemy.exc import DBAPIError

from app.providers.base import ProviderError

SQLSTATE_HTTP = {
    "23514": 422,
    "23505": 409,
    "23P01": 409,
    "23503": 422,
    "23001": 409,
    "P0002": 503,
}


def _sqlstate(exc: DBAPIError) -> str | None:
    original = exc.orig
    return getattr(original, "sqlstate", None) or getattr(original, "pgcode", None)


def install_exception_handlers(app: FastAPI) -> None:
    @app.exception_handler(ProviderError)
    async def provider_error(_request: Request, exc: ProviderError) -> JSONResponse:
        return JSONResponse(
            status_code=503,
            content={
                "detail": str(exc),
                "provider": exc.provider,
                "lastSuccess": exc.last_success.isoformat() if exc.last_success else None,
            },
        )

    @app.exception_handler(DBAPIError)
    async def database_error(_request: Request, exc: DBAPIError) -> JSONResponse:
        sqlstate = _sqlstate(exc)
        status_code = SQLSTATE_HTTP.get(sqlstate or "", 500)
        detail = (
            str(exc.orig).splitlines()[0] if status_code != 500 else "Database operation failed"
        )
        body: dict[str, object] = {"detail": detail}
        if sqlstate == "P0002":
            body["provider"] = "fx"
            body["lastSuccess"] = None
        return JSONResponse(status_code=status_code, content=body)
