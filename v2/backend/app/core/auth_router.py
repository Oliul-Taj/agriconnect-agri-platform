from __future__ import annotations

from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core import audit, security
from app.core.accounts import User
from app.core.config import get_settings
from app.core.database import get_db, utcnow
from app.core.qr import qr_svg

router = APIRouter(prefix="/auth", tags=["Auth"])


class LoginIn(BaseModel):
    email: str = Field(max_length=200)
    password: str = Field(max_length=200)
    code: str | None = None


class RefreshIn(BaseModel):
    refresh_token: str


class CodeIn(BaseModel):
    code: str


@router.post("/login")
def login(body: LoginIn, db: Session = Depends(get_db)):
    user = db.scalar(select(User).where(User.email == body.email.strip().lower()))
    if user and user.locked_until and user.locked_until > utcnow():
        raise HTTPException(429, "Too many attempts. Try again in 15 minutes.")
    good = security.verify_password(body.password, user.password_hash if user else security.DUMMY_HASH)
    if good and user and user.is_active and user.totp_enabled:
        if not body.code:
            raise HTTPException(401, {"code": "mfa_required", "message": "Enter the 6-digit code from your authenticator app."})
        good = security.totp_ok(user.totp_secret or "", body.code)
    if not (user and good and user.is_active):
        if user:
            user.failed_logins += 1
            if user.failed_logins >= 6:
                user.locked_until, user.failed_logins = utcnow() + timedelta(minutes=15), 0
            db.commit()
        raise HTTPException(401, "Email, password or code is not correct.")
    user.failed_logins, user.locked_until = 0, None
    audit.record(db, user, "auth.login", "user", user.id)
    out = security.issue_tokens(db, user)
    db.commit()
    return out


@router.post("/refresh")
def refresh(body: RefreshIn, db: Session = Depends(get_db)):
    out = security.rotate(db, body.refresh_token)
    db.commit()
    return out


@router.post("/logout", status_code=204)
def logout(body: RefreshIn, db: Session = Depends(get_db)):
    security.end_session(db, body.refresh_token)
    db.commit()


@router.get("/me")
def me(user: User = Depends(security.current_user)):
    return security.user_out(user)


class PasswordIn(BaseModel):
    current: str = Field(max_length=200)
    new: str = Field(min_length=10, max_length=200)


@router.post("/password")
def change_password(body: PasswordIn, user: User = Depends(security.current_user), db: Session = Depends(get_db)):
    if not security.verify_password(body.current, user.password_hash):
        raise HTTPException(400, "Current password is not correct.")
    user.password_hash = security.hash_password(body.new)
    security.end_all(db, user)
    audit.record(db, user, "auth.password_changed", "user", user.id)
    out = security.issue_tokens(db, user)
    db.commit()
    return out


@router.post("/mfa/setup")
def mfa_setup(user: User = Depends(security.current_user), db: Session = Depends(get_db)):
    if user.totp_enabled:
        raise HTTPException(409, "Two-step sign-in is already on.")
    user.totp_secret = security.new_totp_secret()
    db.commit()
    uri = f"otpauth://totp/agriconnect:{user.email}?secret={user.totp_secret}&issuer=agriconnect"
    return {"secret": user.totp_secret, "qr_svg": qr_svg(uri)}


@router.post("/mfa/enable")
def mfa_enable(body: CodeIn, user: User = Depends(security.current_user), db: Session = Depends(get_db)):
    if not user.totp_secret or not security.totp_ok(user.totp_secret, body.code):
        raise HTTPException(400, "That code does not match. Check your phone's clock and try again.")
    user.totp_enabled = True
    audit.record(db, user, "auth.mfa_enabled", "user", user.id)
    db.commit()
    return security.user_out(user)


@router.get("/sandbox")
def sandbox(db: Session = Depends(get_db)):
    """Demo sign-ins for the login screen. Empty whenever sandbox mode is off."""
    if not get_settings().SANDBOX:
        return []
    from app.seed import SANDBOX_ACCOUNTS, SANDBOX_PASSWORD

    return [{**a, "password": SANDBOX_PASSWORD} for a in SANDBOX_ACCOUNTS]
