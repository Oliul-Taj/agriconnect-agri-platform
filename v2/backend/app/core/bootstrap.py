from __future__ import annotations

import os

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.accounts import Tenant, User
from app.core.config import get_settings
from app.core.security import hash_password


def ensure_admin(db: Session, role: str, tenant_name: str) -> None:
    """Production first run: creates one admin from AGRI_ADMIN_EMAIL / AGRI_ADMIN_PASSWORD."""
    email, password = os.getenv("AGRI_ADMIN_EMAIL"), os.getenv("AGRI_ADMIN_PASSWORD")
    if not (email and password) or db.scalar(select(User.id).limit(1)):
        return
    if len(password) < 12:
        raise RuntimeError("AGRI_ADMIN_PASSWORD must be at least 12 characters")
    tenant = Tenant(name=tenant_name)
    db.add(tenant)
    db.flush()
    db.add(User(tenant_id=tenant.id, email=email.lower(), password_hash=hash_password(password),
                full_name="Administrator", role=role))
    db.commit()


def demo_users(db: Session, tenant_id: str, accounts: list[dict], password: str, people: dict[str, dict]) -> dict[str, User]:
    assert get_settings().SANDBOX
    hashed, out = hash_password(password), {}
    for a in accounts:
        u = User(tenant_id=tenant_id, email=a["email"], password_hash=hashed, **people[a["email"]])
        db.add(u)
        out[a["email"]] = u
    db.flush()
    return out
