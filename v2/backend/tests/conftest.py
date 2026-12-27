from __future__ import annotations

import os
import sys
import tempfile
from pathlib import Path

os.environ["AGRI_ENV"] = "test"
os.environ["AGRI_DATA_DIR"] = tempfile.mkdtemp(prefix="agriconnect_test_")
os.environ.pop("DATABASE_URL", None)
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.seed import SANDBOX_PASSWORD


@pytest.fixture(scope="session")
def client():
    with TestClient(app) as c:
        yield c


@pytest.fixture(scope="session")
def login(client):
    cache: dict[str, dict] = {}

    def _login(email: str) -> dict:
        if email not in cache:
            r = client.post("/api/v1/auth/login", json={"email": email, "password": SANDBOX_PASSWORD})
            assert r.status_code == 200, r.text
            cache[email] = {"Authorization": f"Bearer {r.json()['access_token']}"}
        return cache[email]

    return _login
