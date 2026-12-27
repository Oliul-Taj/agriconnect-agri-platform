"""Request -> second-person approval -> QR + PIN voucher -> dealer redemption, all audit-chained."""
from __future__ import annotations

import hashlib
import hmac
import secrets
from datetime import date

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.core import audit
from app.core.accounts import User
from app.core.config import get_settings
from app.core.crypto import sign_token, verify_token
from app.core.database import get_db, new_id, utcnow
from app.core.qr import qr_svg
from app.core.security import roles
from app.deps import DEALER, DONOR, HQ, OFFICER, get_farmer
from app.models import Farmer, Programme, Redemption, Stock, Voucher
from app.services import sms

router = APIRouter(tags=["Programmes and vouchers"])
OPEN = ("issued", "part_redeemed")
ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"  # no 0/O/1/I: codes are read aloud


def _pin_hash(voucher_id: str, pin: str) -> str:
    return hmac.new(get_settings().SIGNING_SECRET.encode(), f"{voucher_id}:{pin}".encode(), hashlib.sha256).hexdigest()


def programme_out(p: Programme) -> dict:
    return {c: getattr(p, c) for c in ("id", "name", "name_bn", "item", "unit", "unit_value_bdt", "total_qty",
                                       "max_per_farmer", "committed_qty", "ends_on")}


def voucher_out(v: Voucher) -> dict:
    return {"id": v.id, "code": v.code, "status": v.status, "qty": v.qty, "redeemed_qty": v.redeemed_qty, "note": v.note,
            "item": v.programme.item, "unit": v.programme.unit, "programme": v.programme.name, "programme_bn": v.programme.name_bn,
            "farmer": {"id": v.farmer.id, "code": v.farmer.code, "name": v.farmer.name, "upazila": v.farmer.upazila},
            "created_at": v.created_at, "requested_by": v.requested_by}


class ProgrammeIn(BaseModel):
    name: str = Field(min_length=3, max_length=160)
    name_bn: str = Field("", max_length=160)
    item: str = Field(min_length=2, max_length=60)
    unit: str = Field("kg", max_length=10)
    unit_value_bdt: float = Field(0, ge=0)
    total_qty: float = Field(gt=0)
    max_per_farmer: float = Field(gt=0)
    ends_on: date


@router.get("/programmes")
def programmes(user: User = Depends(roles(HQ, OFFICER, DONOR)), db: Session = Depends(get_db)):
    return [programme_out(p) for p in db.scalars(select(Programme).where(Programme.tenant_id == user.tenant_id).order_by(Programme.ends_on))]


@router.post("/programmes", status_code=201)
def create_programme(body: ProgrammeIn, user: User = Depends(roles(HQ)), db: Session = Depends(get_db)):
    if body.max_per_farmer > body.total_qty:
        raise HTTPException(422, "The per-farmer limit cannot be more than the total.")
    p = Programme(tenant_id=user.tenant_id, **{**body.model_dump(), "name_bn": body.name_bn or body.name})
    db.add(p)
    db.flush()
    audit.record(db, user, "programme.created", "programme", p.id, {"name": p.name, "total": p.total_qty})
    db.commit()
    return programme_out(p)


class RequestIn(BaseModel):
    farmer_id: str
    programme_id: str
    qty: float = Field(gt=0)
    note: str = Field("", max_length=300)


@router.get("/vouchers")
def list_vouchers(status: str = "", user: User = Depends(roles(HQ, OFFICER, DONOR)), db: Session = Depends(get_db)):
    q = select(Voucher).join(Farmer).where(Voucher.tenant_id == user.tenant_id)
    if user.role == OFFICER:
        q = q.where(Farmer.upazila == user.scope)
    if status:
        q = q.where(Voucher.status == status)
    return [voucher_out(v) for v in db.scalars(q.order_by(Voucher.created_at.desc()).limit(200))]


@router.post("/vouchers", status_code=201)
def request_voucher(body: RequestIn, user: User = Depends(roles(HQ, OFFICER)), db: Session = Depends(get_db)):
    f = get_farmer(db, user, body.farmer_id)
    p = db.scalar(select(Programme).where(Programme.id == body.programme_id, Programme.tenant_id == user.tenant_id))
    if not p:
        raise HTTPException(404, "Programme not found.")
    if p.ends_on < utcnow().date():
        raise HTTPException(409, "This programme has ended.")
    # Take the write lock first, then check limits, so parallel requests cannot both slip under them.
    ok = db.execute(update(Programme).where(Programme.id == p.id, Programme.committed_qty + body.qty <= Programme.total_qty)
                    .values(committed_qty=Programme.committed_qty + body.qty)).rowcount
    if not ok:
        raise HTTPException(409, "Not enough left in this programme.")
    already = sum(v.qty for v in db.scalars(select(Voucher).where(
        Voucher.farmer_id == f.id, Voucher.programme_id == p.id, Voucher.status.not_in(("rejected", "cancelled")))))
    if already + body.qty > p.max_per_farmer:
        raise HTTPException(409, f"Limit is {p.max_per_farmer:g} {p.unit} per farmer; {already:g} already given.")
    v = Voucher(tenant_id=user.tenant_id, code="".join(secrets.choice(ALPHABET) for _ in range(8)), programme=p, farmer=f,
                qty=body.qty, requested_by=user.id, note=body.note)
    db.add(v)
    audit.record(db, user, "voucher.requested", "voucher", v.code, {"farmer": f.code, "item": p.item, "qty": body.qty})
    db.commit()
    db.refresh(p)
    return voucher_out(v)


class DecisionIn(BaseModel):
    approve: bool
    note: str = Field("", max_length=300)


@router.post("/vouchers/{voucher_id}/decision")
def decide(voucher_id: str, body: DecisionIn, user: User = Depends(roles(HQ)), db: Session = Depends(get_db)):
    v = _voucher(db, user, voucher_id)
    if v.requested_by == user.id:
        raise HTTPException(403, "A second person must approve your own request.")
    if not body.approve and len(body.note.strip()) < 3:
        raise HTTPException(422, "Write a short reason for rejecting.")
    pin = f"{secrets.randbelow(10_000):04d}"
    new = {"status": "issued", "pin_hash": _pin_hash(v.id, pin), "issued_at": utcnow()} if body.approve else {"status": "rejected"}
    if not db.execute(update(Voucher).where(Voucher.id == v.id, Voucher.status == "pending")
                      .values(decided_by=user.id, note=body.note or v.note, **new)).rowcount:
        raise HTTPException(409, "This request was already decided.")
    messages = []
    if body.approve:
        p = v.programme
        messages.append(sms.queue(db, user.tenant_id, new_id(), "voucher", v.farmer.phone,
                        f"AgriConnect: {v.qty:g} {p.unit} {p.item}. কোড {v.code}, পিন {pin}. ডিলার ছাড়া কাউকে পিন দেবেন না।"))
    else:
        _release(db, v, v.qty)
    audit.record(db, user, "voucher.approved" if body.approve else "voucher.rejected", "voucher", v.code,
                 {"farmer": v.farmer.code, "qty": v.qty, "note": body.note})
    db.commit()
    sms.deliver(db, messages)
    db.refresh(v)
    out = voucher_out(v)
    if get_settings().SANDBOX and body.approve:
        out["sandbox_pin"] = pin  # no real SMS in the demo
    return out


@router.post("/vouchers/{voucher_id}/cancel")
def cancel(voucher_id: str, body: DecisionIn, user: User = Depends(roles(HQ)), db: Session = Depends(get_db)):
    v = _voucher(db, user, voucher_id)
    if not db.execute(update(Voucher).where(Voucher.id == v.id, Voucher.status.in_(OPEN)).values(status="cancelled", note=body.note)).rowcount:
        raise HTTPException(409, "Only an open voucher can be cancelled.")
    db.refresh(v)
    _release(db, v, v.qty - v.redeemed_qty)
    audit.record(db, user, "voucher.cancelled", "voucher", v.code, {"note": body.note, "returned": v.qty - v.redeemed_qty})
    db.commit()
    return voucher_out(v)


@router.get("/vouchers/{voucher_id}/card")
def card(voucher_id: str, user: User = Depends(roles(HQ, OFFICER)), db: Session = Depends(get_db)):
    v = _voucher(db, user, voucher_id)
    if user.role == OFFICER and v.farmer.upazila != user.scope:
        raise HTTPException(404, "Voucher not found.")
    if v.status not in OPEN:
        raise HTTPException(409, "Only an open voucher has a card.")
    return {**voucher_out(v), "qr_svg": qr_svg(sign_token("AGV", {"c": v.code}))}


# --- Dealer counter --------------------------------------------------------------------------
class LookupIn(BaseModel):
    code: str = Field(max_length=400)


class RedeemIn(BaseModel):
    request_id: str = Field(min_length=8, max_length=40)
    code: str = Field(max_length=400)
    pin: str = Field(pattern=r"^\d{4}$")
    qty: float = Field(gt=0)


@router.post("/dealer/lookup")
def lookup(body: LookupIn, user: User = Depends(roles(DEALER)), db: Session = Depends(get_db)):
    v = _by_code(db, user, body.code)
    stock = db.get(Stock, (user.id, v.programme.item))
    # The dealer sees what is needed at the counter, never NID, phone or land records.
    return {"code": v.code, "status": v.status, "farmer_name": v.farmer.name, "upazila": v.farmer.upazila, "item": v.programme.item,
            "unit": v.programme.unit, "remaining": v.qty - v.redeemed_qty, "stock": stock.qty if stock else 0,
            "locked": v.pin_failures >= 5, "expired": v.programme.ends_on < utcnow().date()}


@router.post("/dealer/redeem")
def redeem(body: RedeemIn, user: User = Depends(roles(DEALER)), db: Session = Depends(get_db)):
    done = db.get(Redemption, body.request_id)
    if done:  # retry after a dropped connection
        if done.dealer_id != user.id:
            raise HTTPException(409, "Request number already used.")
        return _receipt(done)
    v = _by_code(db, user, body.code)
    if v.programme.ends_on < utcnow().date():
        raise HTTPException(409, "This programme has ended.")
    if v.pin_failures >= 5:
        raise HTTPException(423, "Locked after 5 wrong PINs. The farmer must contact the officer.")
    if v.status not in OPEN:
        raise HTTPException(409, f"This voucher is {v.status.replace('_', ' ')}.")
    if not hmac.compare_digest(v.pin_hash or "", _pin_hash(v.id, body.pin)):
        db.execute(update(Voucher).where(Voucher.id == v.id).values(pin_failures=Voucher.pin_failures + 1))
        audit.record(db, user, "voucher.wrong_pin", "voucher", v.code, {"attempt": v.pin_failures + 1})
        db.commit()
        raise HTTPException(403, f"Wrong PIN. {max(0, 4 - v.pin_failures)} tries left.")
    if not db.execute(update(Voucher).where(Voucher.id == v.id, Voucher.status.in_(OPEN), Voucher.redeemed_qty + body.qty <= Voucher.qty)
                      .values(redeemed_qty=Voucher.redeemed_qty + body.qty, pin_failures=0)).rowcount:
        raise HTTPException(409, "That is more than what is left on this voucher.")
    item = v.programme.item
    if not db.execute(update(Stock).where(Stock.dealer_id == user.id, Stock.item == item, Stock.qty >= body.qty)
                      .values(qty=Stock.qty - body.qty)).rowcount:
        raise HTTPException(409, "Not enough stock recorded in your shop.")
    db.refresh(v)
    v.status = "redeemed" if v.redeemed_qty >= v.qty else "part_redeemed"
    r = Redemption(id=body.request_id, tenant_id=user.tenant_id, voucher=v, dealer_id=user.id, qty=body.qty)
    db.add(r)
    r.audit_hash = audit.record(db, user, "voucher.redeemed", "voucher", v.code,
                                {"farmer": v.farmer.code, "item": item, "qty": body.qty, "left": v.qty - v.redeemed_qty}).hash
    db.commit()
    return _receipt(r)


class StockIn(BaseModel):
    item: str = Field(min_length=2, max_length=60)
    qty: float = Field(gt=0, le=1_000_000)
    reference: str = Field(min_length=2, max_length=80)


@router.get("/dealer/shop")
def shop(user: User = Depends(roles(DEALER)), db: Session = Depends(get_db)):
    recent = db.scalars(select(Redemption).where(Redemption.dealer_id == user.id).order_by(Redemption.at.desc()).limit(30))
    return {"stock": [{"item": s.item, "qty": s.qty} for s in db.scalars(select(Stock).where(Stock.dealer_id == user.id).order_by(Stock.item))],
            "recent": [_receipt(r) for r in recent]}


@router.post("/dealer/stock")
def add_stock(body: StockIn, user: User = Depends(roles(DEALER)), db: Session = Depends(get_db)):
    s = db.get(Stock, (user.id, body.item))
    if s:
        db.execute(update(Stock).where(Stock.dealer_id == user.id, Stock.item == body.item).values(qty=Stock.qty + body.qty))
    else:
        db.add(Stock(dealer_id=user.id, item=body.item, qty=body.qty))
    audit.record(db, user, "stock.received", "stock", body.item, {"qty": body.qty, "reference": body.reference})
    db.commit()
    return shop(user, db)


def _receipt(r: Redemption) -> dict:
    v = r.voucher
    return {"id": r.id, "at": r.at, "code": v.code, "farmer_name": v.farmer.name, "item": v.programme.item, "unit": v.programme.unit,
            "qty": r.qty, "remaining": v.qty - v.redeemed_qty, "audit_hash": r.audit_hash}


def _release(db: Session, v: Voucher, qty: float) -> None:
    db.execute(update(Programme).where(Programme.id == v.programme_id).values(committed_qty=Programme.committed_qty - qty))


def _voucher(db: Session, user: User, voucher_id: str) -> Voucher:
    v = db.scalar(select(Voucher).where(Voucher.id == voucher_id, Voucher.tenant_id == user.tenant_id))
    if not v:
        raise HTTPException(404, "Voucher not found.")
    return v


def _by_code(db: Session, user: User, raw: str) -> Voucher:
    raw = raw.strip()
    if raw.startswith("AGV."):
        body = verify_token("AGV", raw)
        if not body:
            raise HTTPException(400, "This QR code is not genuine.")
        code = body["c"]
    else:
        code = raw.upper().replace(" ", "").replace("-", "")
    v = db.scalar(select(Voucher).where(Voucher.code == code, Voucher.tenant_id == user.tenant_id))
    if not v or v.status in ("pending", "rejected"):
        raise HTTPException(404, "No voucher with that code.")
    return v
