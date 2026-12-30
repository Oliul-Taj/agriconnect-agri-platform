"""Application factory: security headers, request IDs, rate limiting, health checks."""
from __future__ import annotations

import time
import uuid
from collections import defaultdict, deque
from contextlib import asynccontextmanager

from fastapi import APIRouter, FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text

from app.core.auth_router import router as auth_router
from app.core.config import get_settings
from app.core.database import SessionLocal
from app.core.migrate import prepare_database
from app.core.team_router import router as team_router


def create_app(description: str, routers: list[APIRouter], seed) -> FastAPI:
    s = get_settings()

    @asynccontextmanager
    async def lifespan(_: FastAPI):
        prepare_database()
        with SessionLocal() as db:
            seed(db)
        yield

    app = FastAPI(title=s.APP_NAME, version=s.APP_VERSION, description=description, lifespan=lifespan,
                  openapi_url=f"{s.API_PREFIX}/openapi.json", docs_url=f"{s.API_PREFIX}/docs")
    app.add_middleware(CORSMiddleware, allow_origins=s.CORS_ORIGINS, allow_credentials=True,
                       allow_methods=["*"], allow_headers=["*"])
    buckets: dict[str, deque] = defaultdict(deque)

    @app.middleware("http")
    async def guard(request: Request, call_next):
        # Per-process limiter; put Redis or the gateway in front when running several workers.
        if s.ENVIRONMENT != "test" and request.url.path.startswith(s.API_PREFIX):
            ip = request.client.host if request.client else "?"
            strict = request.url.path.endswith("/auth/login")
            q, limit, now = buckets[f"{ip}:{strict}"], 20 if strict else s.RATE_LIMIT_PER_MINUTE, time.monotonic()
            while q and now - q[0] > 60:
                q.popleft()
            if len(q) >= limit:
                return JSONResponse({"detail": "Too many requests. Wait a minute."}, 429, {"Retry-After": "60"})
            q.append(now)
        res = await call_next(request)
        res.headers["X-Request-ID"] = request.headers.get("X-Request-ID", uuid.uuid4().hex[:12])[:64]
        res.headers["X-Content-Type-Options"] = "nosniff"
        res.headers["X-Frame-Options"] = "DENY"
        res.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        if request.url.path.startswith(s.API_PREFIX):
            res.headers.setdefault("Cache-Control", "no-store")
        if not s.is_dev:
            res.headers["Strict-Transport-Security"] = "max-age=63072000; includeSubDomains"
        return res

    @app.get("/healthz", tags=["System"])
    def healthz():
        return {"status": "ok", "version": s.APP_VERSION}

    @app.get("/readyz", tags=["System"])
    def readyz():
        try:
            with SessionLocal() as db:
                db.execute(text("SELECT 1"))
            return {"ready": True}
        except Exception:
            return JSONResponse({"ready": False}, 503)

    for r in [auth_router, team_router, *routers]:
        app.include_router(r, prefix=s.API_PREFIX)
    return app
