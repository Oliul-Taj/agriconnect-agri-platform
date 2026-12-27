"""Dashboard, risk signals, broadcast, offline sync, audit and donor export."""
from __future__ import annotations

import csv
import io
from collections import Counter, defaultdict
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field, ValidationError
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core import audit
from app.core.accounts import AuditEvent, User
from app.core.crypto import public_key_hex
from app.core.database import get_db, new_id, utcnow
from app.core.security import roles
from app.deps import DONOR, HQ, OFFICER, farmer_out, farmers_for
from app.models import Broadcast, CropCase, CropTarget, Farmer, Programme, Redemption, Sms, SyncOp, Voucher
from app.routers.crop_cases import CaseIn, case_out, create_case
from app.routers.farmers import FarmerIn, FarmerPatch, create_farmer, patch_farmer
from app.services import sms

router = APIRouter(tags=["Operations"])


@router.get("/dashboard")
def dashboard(user: User = Depends(roles(HQ, DONOR, OFFICER)), db: Session = Depends(get_db)):
    farmers = db.scalars(farmers_for(user)).all()
    ids = {f.id: f for f in farmers}
    vouchers = [v for v in db.scalars(select(Voucher).where(Voucher.tenant_id == user.tenant_id)) if v.farmer_id in ids]
    cases = [c for c in db.scalars(select(CropCase).where(CropCase.tenant_id == user.tenant_id)) if c.farmer_id in ids]
    districts: dict[str, dict] = defaultdict(lambda: {"farmers": 0, "issued": 0.0, "redeemed": 0.0, "open_cases": 0})
    for f in farmers:
        districts[f.district]["farmers"] += 1
    live = [v for v in vouchers if v.status in ("issued", "part_redeemed", "redeemed")]
    for v in live:
        d = districts[ids[v.farmer_id].district]
        d["issued"] += v.qty
        d["redeemed"] += v.redeemed_qty
    for c in cases:
        if c.status != "closed":
            districts[ids[c.farmer_id].district]["open_cases"] += 1
    progs = {p.id: p for p in db.scalars(select(Programme).where(Programme.tenant_id == user.tenant_id))}
    red_by_prog = Counter()
    for v in vouchers:
        red_by_prog[v.programme_id] += v.redeemed_qty
    return {
        "farmers": len(farmers), "with_plot": sum(1 for f in farmers if f.plot),
        "pending": sum(v.status == "pending" for v in vouchers), "open_vouchers": sum(v.status in ("issued", "part_redeemed") for v in vouchers),
        "value_delivered": round(sum(v.redeemed_qty * progs[v.programme_id].unit_value_bdt for v in vouchers)),
        "cases_review": sum(c.status == "review" for c in cases),
        "districts": [{"name": k, **v} for k, v in sorted(districts.items())],
        "programmes": [{"id": p.id, "name": p.name, "name_bn": p.name_bn, "item": p.item, "unit": p.unit, "total": p.total_qty,
                        "committed": p.committed_qty, "redeemed": red_by_prog[p.id], "ends_on": p.ends_on} for p in progs.values()],
        "targets": [{"id": t.id, "crop": t.crop, "season": t.season, "district": t.district, "target": t.target_mt, "actual": t.actual_mt,
                     "cost": t.cost_bdt, "price": t.price_bdt} for t in db.scalars(select(CropTarget).where(CropTarget.tenant_id == user.tenant_id))],
        "outbreaks": _outbreaks(cases, ids),
    }


def _outbreaks(cases: list[CropCase], farmers: dict[str, Farmer]) -> list[dict]:
    """Three or more separate farms with one condition in one upazila within 14 days."""
    since, groups = utcnow() - timedelta(days=14), defaultdict(set)
    for c in cases:
        if c.condition and c.created_at >= since:
            f = farmers[c.farmer_id]
            groups[(c.condition, f.upazila, f.district)].add(f.id)
    from app.services.crop_doctor import CONDITIONS
    return [{"condition": k[0], "en": CONDITIONS[k[0]][0], "bn": CONDITIONS[k[0]][1], "upazila": k[1], "district": k[2], "farms": len(v)}
            for k, v in groups.items() if len(v) >= 3]


@router.get("/risk")
def risk(user: User = Depends(roles(HQ, DONOR)), db: Session = Depends(get_db)):
    """Signals worth a visit. They are prompts for checking, not findings of fraud."""
    out, farmers = [], db.scalars(farmers_for(user)).all()
    phones = defaultdict(list)
    for f in farmers:
        phones[f.phone_index].append(f)
        if f.plot_decimal and f.land_decimal > f.plot_decimal * 1.25:
            out.append({"kind": "land", "title": f.code, "where": f.upazila, "declared": f.land_decimal, "measured": f.plot_decimal})
    for group in phones.values():
        if len(group) >= 3:
            out.append({"kind": "phone", "title": ", ".join(f.code for f in group), "where": group[0].upazila, "count": len(group)})
    by_dealer = defaultdict(list)
    for r in db.scalars(select(Redemption).where(Redemption.tenant_id == user.tenant_id).order_by(Redemption.at)):
        by_dealer[r.dealer_id].append(r.at)
    for dealer, times in by_dealer.items():
        best = lo = 0
        for hi, t in enumerate(times):
            while t - times[lo] > timedelta(minutes=10):
                lo += 1
            best = max(best, hi - lo + 1)
        if best >= 8:
            out.append({"kind": "burst", "title": db.get(User, dealer).full_name, "where": "", "count": best})
    for code, n in db.execute(select(AuditEvent.entity_id, func.count()).where(
            AuditEvent.tenant_id == user.tenant_id, AuditEvent.action == "voucher.wrong_pin").group_by(AuditEvent.entity_id)):
        if n >= 3:
            out.append({"kind": "pin", "title": code, "where": "", "count": n})
    return out


class BroadcastIn(BaseModel):
    kind: str = Field(pattern="^(weather|pest|input|general)$")
    body: str = Field(min_length=5, max_length=600)
    upazila: str = ""
    crop: str = ""
    dry_run: bool = True


@router.post("/broadcasts")
def broadcast(body: BroadcastIn, user: User = Depends(roles(HQ, OFFICER)), db: Session = Depends(get_db)):
    q = farmers_for(user)
    if body.upazila:
        q = q.where(Farmer.upazila == body.upazila)
    if body.crop:
        q = q.where(Farmer.crop == body.crop)
    people = {f.phone_index: f for f in db.scalars(q)}  # one SMS per phone, even when shared
    seg = sms.segments(body.body)
    out = {"recipients": len(people), "segments_each": seg, "segments_total": seg * len(people), "live": sms.live(), "sent": False}
    if body.dry_run:
        return out
    if not people:
        raise HTTPException(409, "Nobody matches this audience.")
    b = Broadcast(id=new_id(), tenant_id=user.tenant_id, kind=body.kind, body=body.body, recipients=len(people), segments=seg * len(people),
                  audience=" · ".join(x for x in (body.upazila or user.scope or "All areas", body.crop) if x), sent_by=user.full_name)
    db.add(b)
    msgs = [sms.queue(db, user.tenant_id, b.id, body.kind, f.phone, body.body) for f in people.values()]
    audit.record(db, user, "broadcast.sent", "broadcast", b.id, {"kind": b.kind, "audience": b.audience, "recipients": b.recipients})
    db.commit()
    sms.deliver(db, msgs)
    return {**out, "sent": True}


@router.get("/broadcasts")
def broadcasts(user: User = Depends(roles(HQ, OFFICER)), db: Session = Depends(get_db)):
    rows = db.scalars(select(Broadcast).where(Broadcast.tenant_id == user.tenant_id).order_by(Broadcast.created_at.desc()).limit(30)).all()
    status = defaultdict(Counter)
    for batch, st, n in db.execute(select(Sms.batch, Sms.status, func.count()).where(Sms.batch.in_([r.id for r in rows])).group_by(Sms.batch, Sms.status)):
        status[batch][st] = n
    return {"live": sms.live(), "items": [{"id": b.id, "kind": b.kind, "body": b.body, "audience": b.audience, "recipients": b.recipients,
            "segments": b.segments, "sent_by": b.sent_by, "created_at": b.created_at, "status": status[b.id]} for b in rows]}


class Op(BaseModel):
    id: str = Field(min_length=8, max_length=40)
    type: str
    target: str | None = None
    data: dict


class SyncIn(BaseModel):
    ops: list[Op] = Field(max_length=200)


@router.post("/sync")
def sync(body: SyncIn, user: User = Depends(roles(OFFICER, HQ)), db: Session = Depends(get_db)):
    """Applies queued field work in order. Each item succeeds or fails alone; repeats are harmless."""
    results, made = [], {}
    for op in body.ops:
        seen = db.get(SyncOp, op.id)
        if seen:
            if seen.user_id == user.id:
                results.append(seen.result)
                if seen.result.get("server_id"):
                    made[op.id] = seen.result["server_id"]
            continue
        try:
            with db.begin_nested():
                if op.type == "farmer.create":
                    rec = farmer_out(create_farmer(db, user, FarmerIn(**op.data)), True)
                elif op.type == "farmer.update":
                    rec = farmer_out(patch_farmer(db, user, op.target or "", FarmerPatch(**op.data)), True)
                elif op.type == "case.create":
                    # A case may point at a farmer registered offline in this same queue.
                    ref = op.data.get("farmer_id", "")
                    if ref not in made and (prev := db.get(SyncOp, ref)):
                        made[ref] = prev.result.get("server_id", "")
                    rec = case_out(create_case(db, user, CaseIn(**{**op.data, "farmer_id": made.get(ref, ref)})))
                else:
                    raise HTTPException(422, "Unknown kind of work.")
            made[op.id] = rec["id"]
            res = {"id": op.id, "status": "applied", "server_id": rec["id"], "message": rec.get("code", "")}
        except ValidationError as e:
            res = {"id": op.id, "status": "rejected", "message": "; ".join(f"{x['loc'][-1]}: {x['msg']}" for x in e.errors())}
        except HTTPException as e:
            res = {"id": op.id, "status": "conflict" if e.status_code == 409 else "rejected", "message": str(e.detail)}
        if res["status"] == "applied":  # failed work can be corrected and sent again
            db.add(SyncOp(id=op.id, user_id=user.id, result=res))
        db.commit()
        results.append(res)
    return {"results": results}


@router.get("/audit")
def audit_log(limit: int = 100, before: int | None = None, user: User = Depends(roles(HQ, DONOR)), db: Session = Depends(get_db)):
    q = select(AuditEvent).where(AuditEvent.tenant_id == user.tenant_id)
    if before:
        q = q.where(AuditEvent.seq < before)
    return [{c: getattr(e, c) for c in ("seq", "at", "actor", "action", "entity", "entity_id", "detail", "hash")}
            for e in db.scalars(q.order_by(AuditEvent.seq.desc()).limit(min(limit, 200)))]


@router.post("/audit/verify")
def verify(user: User = Depends(roles(HQ, DONOR)), db: Session = Depends(get_db)):
    return {**audit.verify_chain(db), "public_key": public_key_hex()}


@router.post("/audit/checkpoint")
def checkpoint(user: User = Depends(roles(HQ)), db: Session = Depends(get_db)):
    if not audit.verify_chain(db)["valid"]:
        raise HTTPException(409, "The log is damaged; a checkpoint would hide that.")
    cp = audit.make_checkpoint(db)
    db.commit()
    return {"seq": cp.seq, "hash": cp.hash, "signature": cp.signature, "public_key": public_key_hex()}


@router.get("/export/redemptions.csv")
def export(user: User = Depends(roles(HQ, DONOR)), db: Session = Depends(get_db)):
    def safe(v):  # stops spreadsheet formulas hidden in names
        s = str(v)
        return "'" + s if s[:1] in "=+-@\t\r" else s

    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["time_utc", "voucher", "farmer_code", "district", "upazila", "item", "qty", "unit", "value_bdt", "dealer", "audit_hash"])
    for r in db.scalars(select(Redemption).where(Redemption.tenant_id == user.tenant_id).order_by(Redemption.at)):
        v, p, f = r.voucher, r.voucher.programme, r.voucher.farmer
        w.writerow([safe(x) for x in (r.at.isoformat(), v.code, f.code, f.district, f.upazila, p.item, r.qty, p.unit,
                                      r.qty * p.unit_value_bdt, db.get(User, r.dealer_id).full_name, r.audit_hash)])
    audit.record(db, user, "export.redemptions", "report", "csv")
    db.commit()
    return StreamingResponse(iter(["\ufeff" + buf.getvalue()]), media_type="text/csv",
                             headers={"Content-Disposition": "attachment; filename=redemptions.csv"})
