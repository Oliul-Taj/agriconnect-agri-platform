from __future__ import annotations

from fastapi import HTTPException
from sqlalchemy import Select, select

from app.core.accounts import User
from app.core.crypto import mask
from app.models import Farmer

HQ, OFFICER, DEALER, AGRONOMIST, DONOR = "hq", "officer", "dealer", "agronomist", "donor"


def farmers_for(user: User) -> Select:
    """Officers only ever see their own upazila."""
    q = select(Farmer).where(Farmer.tenant_id == user.tenant_id)
    return q.where(Farmer.upazila == user.scope) if user.role == OFFICER else q


def get_farmer(db, user: User, farmer_id: str) -> Farmer:
    f = db.scalar(farmers_for(user).where(Farmer.id == farmer_id))
    if not f:
        raise HTTPException(404, "Farmer not found in your area.")
    return f


def farmer_out(f: Farmer, full: bool = False) -> dict:
    out = {"id": f.id, "code": f.code, "name": f.name, "nid": mask(f.nid), "phone": f.phone if full else mask(f.phone, 3),
           "district": f.district, "upazila": f.upazila, "village": f.village, "crop": f.crop,
           "land_decimal": f.land_decimal, "plot_decimal": f.plot_decimal, "version": f.version, "created_at": f.created_at}
    if full:
        out["plot"] = f.plot
    return out
