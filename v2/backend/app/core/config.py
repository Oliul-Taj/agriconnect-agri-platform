"""Environment-driven settings. Production refuses to start without real secrets."""
from __future__ import annotations

import os
from functools import lru_cache
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent.parent
DATA_DIR = Path(os.getenv("AGRI_DATA_DIR", BASE_DIR / "data"))
DATA_DIR.mkdir(parents=True, exist_ok=True)


def _env(name: str, default: str = "") -> str:
    return os.getenv(f"AGRI_{name}", default)


class Settings:
    def __init__(self) -> None:
        self.APP_NAME = "AgriConnect v2 - Input Traceability and Farmer Support"
        self.APP_VERSION = "2.0.0"
        self.ENVIRONMENT = _env("ENV", "development")
        self.API_PREFIX = "/api/v1"
        self.DATABASE_URL = os.getenv("DATABASE_URL", f"sqlite:///{DATA_DIR / 'agriconnect_v2.db'}")
        self.JWT_SECRET = self._secret("JWT_SECRET")
        self.FIELD_KEY = self._secret("FIELD_ENCRYPTION_KEY")
        self.SIGNING_SECRET = self._secret("SIGNING_SECRET")
        self.ACCESS_TOKEN_MINUTES = int(_env("ACCESS_TOKEN_MINUTES", "30"))
        self.REFRESH_TOKEN_DAYS = int(_env("REFRESH_TOKEN_DAYS", "14"))
        self.RATE_LIMIT_PER_MINUTE = int(_env("RATE_LIMIT_PER_MIN", "300"))
        self.CORS_ORIGINS = [
            o.strip()
            for o in _env("CORS_ORIGINS", "http://localhost:5174,http://127.0.0.1:5174").split(",")
            if o.strip()
        ]
        # Sandbox = demo accounts + simulated gateways. Always off in production unless asked for.
        self.SANDBOX = _env("SANDBOX", "true" if self.is_dev else "false").lower() == "true"
        self.UPLOAD_DIR = DATA_DIR / "uploads"
        self.UPLOAD_DIR.mkdir(parents=True, exist_ok=True)

    @property
    def is_dev(self) -> bool:
        return self.ENVIRONMENT in ("development", "test")

    def _secret(self, name: str) -> str:
        value = _env(name)
        if value:
            if not self.is_dev and len(value) < 32:
                raise RuntimeError(f"AGRI_{name} must be at least 32 characters")
            return value
        if self.is_dev:
            return f"dev-only-{name.lower()}-agriconnect-change-me-before-production"
        raise RuntimeError(f"AGRI_{name} must be set in production")


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
