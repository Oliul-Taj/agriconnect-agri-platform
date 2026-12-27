from __future__ import annotations

import base64
import hashlib
import hmac
import os
import secrets
import struct
import time
from datetime import timedelta
from typing import Optional

import bcrypt
import jwt
from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import update
from sqlalchemy.orm import Session

from app.core.accounts import RefreshSession, User
from app.core.config import get_settings
from app.core.database import get_db, new_id, utcnow

_bearer = HTTPBearer(auto_error=False)
_ROUNDS = 4 if get_settings().ENVIRONMENT == "test" else 12


def hash_password(password: str) -> str:
    # Pre-hash so bcrypt's 72-byte limit never truncates Bangla passphrases.
    return bcrypt.hashpw(_prep(password), bcrypt.gensalt(_ROUNDS)).decode()


def verify_password(password: str, hashed: str) -> bool:
    return bcrypt.checkpw(_prep(password), hashed.encode())


def _prep(password: str) -> bytes:
    return base64.b64encode(hashlib.sha256(password.encode()).digest())


DUMMY_HASH = hash_password("timing-equaliser")


# --- TOTP (RFC 6238) -------------------------------------------------------------------------
def new_totp_secret() -> str:
    return base64.b32encode(os.urandom(20)).decode()


def totp_code(secret: str, at: float | None = None) -> str:
    counter = int((time.time() if at is None else at) // 30)
    digest = hmac.new(base64.b32decode(secret), struct.pack(">Q", counter), hashlib.sha1).digest()
    o = digest[-1] & 15
    return f"{(struct.unpack('>I', digest[o:o + 4])[0] & 0x7FFFFFFF) % 1_000_000:06d}"


def totp_ok(secret: str, code: str) -> bool:
    now = time.time()
    return any(hmac.compare_digest(totp_code(secret, now + d), code.strip()) for d in (-30, 0, 30))


# --- Sessions --------------------------------------------------------------------------------
def issue_tokens(db: Session, user: User, family: str | None = None) -> dict:
    s = get_settings()
    now = utcnow()
    access = jwt.encode(
        {"sub": user.id, "role": user.role, "iat": now, "exp": now + timedelta(minutes=s.ACCESS_TOKEN_MINUTES)},
        s.JWT_SECRET, algorithm="HS256",
    )
    refresh = secrets.token_urlsafe(40)
    db.add(RefreshSession(
        token_hash=_h(refresh), family=family or new_id(), user_id=user.id,
        expires_at=now + timedelta(days=s.REFRESH_TOKEN_DAYS),
    ))
    return {"access_token": access, "refresh_token": refresh, "user": user_out(user)}


def rotate(db: Session, refresh: str) -> dict:
    row = db.get(RefreshSession, _h(refresh))
    if not row or row.expires_at < utcnow():
        raise HTTPException(401, "Session expired. Please sign in again.")
    claimed = db.execute(
        update(RefreshSession).where(RefreshSession.token_hash == row.token_hash, RefreshSession.used.is_(False))
        .values(used=True)
    ).rowcount
    if not claimed:  # replayed token: assume theft, end the whole family
        db.execute(update(RefreshSession).where(RefreshSession.family == row.family).values(used=True))
        db.commit()
        raise HTTPException(401, "Session ended for safety. Please sign in again.")
    user = db.get(User, row.user_id)
    if not user or not user.is_active:
        raise HTTPException(401, "Account is not active.")
    return issue_tokens(db, user, row.family)


def end_session(db: Session, refresh: str) -> None:
    row = db.get(RefreshSession, _h(refresh))
    if row:
        db.execute(update(RefreshSession).where(RefreshSession.family == row.family).values(used=True))


def end_all(db: Session, user: User) -> None:
    db.execute(update(RefreshSession).where(RefreshSession.user_id == user.id).values(used=True))


def _h(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def user_out(u: User) -> dict:
    return {"id": u.id, "email": u.email, "full_name": u.full_name, "role": u.role, "scope": u.scope,
            "lang": u.lang, "totp_enabled": u.totp_enabled}


def user_from_token(token: str, db: Session) -> User:
    try:
        sub = jwt.decode(token, get_settings().JWT_SECRET, algorithms=["HS256"])["sub"]
    except (jwt.InvalidTokenError, KeyError):
        raise HTTPException(401, "Please sign in.", headers={"WWW-Authenticate": "Bearer"})
    user = db.get(User, sub)
    if not user or not user.is_active:
        raise HTTPException(401, "Account is not active.")
    return user


def current_user(
    cred: Optional[HTTPAuthorizationCredentials] = Depends(_bearer), db: Session = Depends(get_db)
) -> User:
    return user_from_token(cred.credentials if cred else "", db)


def roles(*allowed: str):
    def check(user: User = Depends(current_user)) -> User:
        if user.role not in allowed:
            raise HTTPException(403, "Your role cannot do this.")
        return user

    return check
