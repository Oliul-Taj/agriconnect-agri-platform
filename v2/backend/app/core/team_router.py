"""Staff accounts. The project's app/roles.py says who administers and which roles can be added."""
from __future__ import annotations

import secrets

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core import audit
from app.core.accounts import RefreshSession, User
from app.core.database import get_db
from app.core.security import hash_password, roles, user_out
from app.roles import ADMIN, STAFF, after_create

router = APIRouter(prefix="/team", tags=["Team"])


class MemberIn(BaseModel):
    full_name: str = Field(min_length=2, max_length=160)
    email: str = Field(pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$", max_length=200)
    role: str
    scope: str | None = Field(None, max_length=80)


@router.get("")
def team(user: User = Depends(roles(ADMIN)), db: Session = Depends(get_db)):
    rows = db.scalars(select(User).where(User.tenant_id == user.tenant_id, User.role.in_(STAFF)).order_by(User.role, User.full_name))
    return {"roles": [{"id": k, **v} for k, v in STAFF.items()], "members": [{**user_out(u), "is_active": u.is_active} for u in rows]}


@router.post("", status_code=201)
def add(body: MemberIn, user: User = Depends(roles(ADMIN)), db: Session = Depends(get_db)):
    if body.role not in STAFF:
        raise HTTPException(422, "Choose a role from the list.")
    if STAFF[body.role]["scope_en"] and not (body.scope or "").strip():
        raise HTTPException(422, f"{STAFF[body.role]['scope_en']} is needed for this role.")
    password = secrets.token_urlsafe(9)
    u = User(tenant_id=user.tenant_id, email=body.email.lower(), full_name=body.full_name, role=body.role,
             scope=(body.scope or "").strip() or None, password_hash=hash_password(password))
    db.add(u)
    try:
        db.flush()
    except IntegrityError:
        raise HTTPException(409, "That email already has an account.")
    after_create(db, u)
    audit.record(db, user, "team.added", "user", u.id, {"email": u.email, "role": u.role})
    db.commit()
    return {**user_out(u), "is_active": True, "password": password}


def _member(db: Session, user: User, member_id: str) -> User:
    u = db.get(User, member_id)
    if not u or u.tenant_id != user.tenant_id or u.role not in STAFF:
        raise HTTPException(404, "Team member not found.")
    if u.id == user.id:
        raise HTTPException(409, "You cannot change your own account here.")
    return u


@router.post("/{member_id}/active")
def set_active(member_id: str, on: bool, user: User = Depends(roles(ADMIN)), db: Session = Depends(get_db)):
    u = _member(db, user, member_id)
    u.is_active = on
    if not on:
        db.execute(update(RefreshSession).where(RefreshSession.user_id == u.id).values(used=True))
    audit.record(db, user, "team.enabled" if on else "team.disabled", "user", u.id, {"email": u.email})
    db.commit()
    return {**user_out(u), "is_active": u.is_active}


@router.post("/{member_id}/reset-password")
def reset(member_id: str, user: User = Depends(roles(ADMIN)), db: Session = Depends(get_db)):
    u, password = _member(db, user, member_id), secrets.token_urlsafe(9)
    u.password_hash, u.totp_enabled, u.totp_secret, u.failed_logins, u.locked_until = hash_password(password), False, None, 0, None
    db.execute(update(RefreshSession).where(RefreshSession.user_id == u.id).values(used=True))
    audit.record(db, user, "team.password_reset", "user", u.id, {"email": u.email})
    db.commit()
    return {**user_out(u), "is_active": u.is_active, "password": password}
