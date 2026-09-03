from __future__ import annotations

from contextlib import asynccontextmanager
from uuid import uuid4

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text

from app.api.v1 import router as v1_router
from app.core.config import get_settings
from app.core.errors import install_exception_handlers
from app.core.tokens import RedisRefreshTokenStore
from app.db.session import dispose_engine, raw_session
from app.services.stream import QuoteBus
from app.workers.scheduler import build_scheduler

settings = get_settings()


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.refresh_tokens = RedisRefreshTokenStore(settings.redis_url)
    app.state.quote_bus = QuoteBus()
    app.state.scheduler = None
    if settings.scheduler_enabled:
        app.state.scheduler = build_scheduler(app.state.quote_bus, settings.market_tz)
        app.state.scheduler.start()
    yield
    if app.state.scheduler is not None:
        app.state.scheduler.shutdown(wait=False)
    await app.state.refresh_tokens.close()
    await dispose_engine()


app = FastAPI(title=settings.app_name, version="1.0.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["GET", "POST"],
    allow_headers=["Authorization", "Content-Type"],
)


@app.middleware("http")
async def request_id_header(request, call_next):
    request_id = request.headers.get("x-request-id") or str(uuid4())
    request.state.request_id = request_id
    response = await call_next(request)
    response.headers["x-request-id"] = request_id
    return response


install_exception_handlers(app)
app.include_router(v1_router, prefix=settings.api_prefix)


@app.get("/health", tags=["operations"])
async def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/ready", tags=["operations"])
async def readiness() -> dict[str, str]:
    try:
        async with raw_session() as session:
            await session.execute(text("SELECT 1"))
    except Exception as exc:
        raise HTTPException(status_code=503, detail="Database is not ready") from exc
    return {"status": "ready"}
