from __future__ import annotations

import re
import secrets

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core import audit
from app.core.accounts import User
from app.core.crypto import blind_index
from app.core.database import get_db, utcnow
from app.core.security import roles
from app.deps import AGRONOMIST, HQ, OFFICER, farmer_out, farmers_for, get_farmer
from app.models import CropCase, Farmer, Voucher
from app.services.crop_doctor import CROPS
from app.services.geo import area_decimal

router = APIRouter(prefix="/farmers", tags=["Farmers"])
_BN = str.maketrans("০১২৩৪৫৬৭৮৯", "0123456789")


def clean_phone(v: str) -> str:
    d = re.sub(r"\D", "", v.translate(_BN)).removeprefix("88")
    if not re.fullmatch(r"01[3-9]\d{8}", d):
        raise ValueError("enter an 11-digit mobile number starting with 01")
    return "+88" + d


class FarmerIn(BaseModel):
    name: str = Field(min_length=2, max_length=160)
    nid: str
    phone: str
    district: str = Field(min_length=2, max_length=80)
    upazila: str = Field(min_length=2, max_length=80)
    village: str = Field("", max_length=120)
    crop: str
    land_decimal: float = Field(ge=0, le=100_000)
    plot: list[list[float]] | None = Field(None, max_length=200)
    consent: bool

    @field_validator("nid")
    @classmethod
    def _nid(cls, v: str) -> str:
        d = re.sub(r"\D", "", v.translate(_BN))
        if len(d) not in (10, 13, 17):
            raise ValueError("NID must have 10, 13 or 17 digits")
        return d

    @field_validator("phone")
    @classmethod
    def _phone(cls, v: str) -> str:
        return clean_phone(v)

    @field_validator("crop")
    @classmethod
    def _crop(cls, v: str) -> str:
        if v not in CROPS:
            raise ValueError("choose a crop from the list")
        return v

    @field_validator("plot")
    @classmethod
    def _plot(cls, v):
        if v and (len(v) < 3 or any(len(p) != 2 or not (88 <= p[0] <= 93 and 20 <= p[1] <= 27) for p in v)):
            raise ValueError("needs at least 3 points inside Bangladesh")
        return v or None


class FarmerPatch(BaseModel):
    version: int
    phone: str | None = None
    village: str | None = Field(None, max_length=120)
    crop: str | None = None
    land_decimal: float | None = Field(None, ge=0, le=100_000)

    @field_validator("phone")
    @classmethod
    def _phone(cls, v):
        return clean_phone(v) if v else v

    @field_validator("crop")
    @classmethod
    def _crop(cls, v):
        if v is not None and v not in CROPS:
            raise ValueError("choose a crop from the list")
        return v


def create_farmer(db: Session, user: User, body: FarmerIn) -> Farmer:
    if not body.consent:
        raise HTTPException(422, "The farmer must agree to registration first.")
    if user.role == OFFICER and body.upazila != user.scope:
        raise HTTPException(403, f"You can only register farmers in {user.scope}.")
    dup = db.scalar(select(Farmer).where(Farmer.tenant_id == user.tenant_id, Farmer.nid_index == blind_index(body.nid)))
    if dup:
        raise HTTPException(409, f"This NID is already registered as {dup.code} in {dup.upazila}.")
    f = Farmer(
        tenant_id=user.tenant_id, code=f"AC-{secrets.randbelow(90_000_000) + 10_000_000}",
        nid_index=blind_index(body.nid), phone_index=blind_index(body.phone), consent_at=utcnow(), created_by=user.id,
        plot_decimal=round(area_decimal(body.plot), 1) if body.plot else None,
        **body.model_dump(exclude={"consent"}),
    )
    db.add(f)
    db.flush()
    audit.record(db, user, "farmer.registered", "farmer", f.id, {"code": f.code, "upazila": f.upazila})
    return f


def patch_farmer(db: Session, user: User, farmer_id: str, body: FarmerPatch) -> Farmer:
    f = get_farmer(db, user, farmer_id)
    if body.version != f.version:
        raise HTTPException(409, "Someone else changed this farmer. Reload and check before saving.")
    changes = body.model_dump(exclude={"version"}, exclude_none=True)
    for k, v in changes.items():
        setattr(f, k, v)
    if "phone" in changes:
        f.phone_index = blind_index(f.phone)
    f.version += 1
    audit.record(db, user, "farmer.updated", "farmer", f.id, {"code": f.code, "fields": sorted(changes)})
    return f


@router.get("")
def list_farmers(q: str = "", crop: str = "", limit: int = 50, offset: int = 0,
                 user: User = Depends(roles(HQ, OFFICER, AGRONOMIST)), db: Session = Depends(get_db)):
    query = farmers_for(user)
    if crop:
        query = query.where(Farmer.crop == crop)
    if q.strip():
        term, digits = q.strip(), re.sub(r"\D", "", q.translate(_BN))
        conds = [Farmer.name.ilike(f"%{term}%"), Farmer.code.ilike(f"%{term}%"), Farmer.village.ilike(f"%{term}%")]
        if len(digits) >= 10:  # encrypted columns: exact match only
            conds += [Farmer.nid_index == blind_index(digits), Farmer.phone_index == blind_index("+88" + digits.removeprefix("88"))]
        query = query.where(or_(*conds))
    total = db.scalar(select(func.count()).select_from(query.subquery()))
    rows = db.scalars(query.order_by(Farmer.created_at.desc()).limit(min(limit, 200)).offset(offset)).all()
    return {"total": total, "items": [farmer_out(f) for f in rows]}


@router.post("", status_code=201)
def register(body: FarmerIn, user: User = Depends(roles(HQ, OFFICER)), db: Session = Depends(get_db)):
    f = create_farmer(db, user, body)
    db.commit()
    return farmer_out(f, True)


@router.get("/{farmer_id}")
def detail(farmer_id: str, user: User = Depends(roles(HQ, OFFICER, AGRONOMIST)), db: Session = Depends(get_db)):
    f = get_farmer(db, user, farmer_id)
    audit.record(db, user, "farmer.viewed", "farmer", f.id, {"code": f.code})
    db.commit()
    vs = db.scalars(select(Voucher).where(Voucher.farmer_id == f.id).order_by(Voucher.created_at.desc()))
    cs = db.scalars(select(CropCase).where(CropCase.farmer_id == f.id).order_by(CropCase.created_at.desc()))
    return {**farmer_out(f, True),
            "vouchers": [{"id": v.id, "code": v.code, "item": v.programme.item, "unit": v.programme.unit, "qty": v.qty,
                          "redeemed_qty": v.redeemed_qty, "status": v.status, "created_at": v.created_at} for v in vs],
            "cases": [{"id": c.id, "condition": c.condition, "status": c.status, "created_at": c.created_at} for c in cs]}


@router.patch("/{farmer_id}")
def update(farmer_id: str, body: FarmerPatch, user: User = Depends(roles(HQ, OFFICER)), db: Session = Depends(get_db)):
    f = patch_farmer(db, user, farmer_id, body)
    db.commit()
    return farmer_out(f, True)
