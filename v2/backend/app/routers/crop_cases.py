from __future__ import annotations

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core import audit
from app.core.accounts import User
from app.core.database import get_db, new_id
from app.core.files import path_of, save_image
from app.core.security import roles
from app.deps import AGRONOMIST, HQ, OFFICER, get_farmer
from app.models import CropCase, Farmer
from app.services import crop_doctor as doctor
from app.services import sms

router = APIRouter(prefix="/cases", tags=["Crop cases"])


class CaseIn(BaseModel):
    farmer_id: str
    crop: str
    symptoms: list[str] = Field(min_length=1, max_length=8)
    note: str = Field("", max_length=1000)

    @field_validator("crop")
    @classmethod
    def _crop(cls, v):
        if v not in doctor.CROPS:
            raise ValueError("choose a crop from the list")
        return v

    @field_validator("symptoms")
    @classmethod
    def _sym(cls, v):
        if any(s not in doctor.SYMPTOMS for s in v):
            raise ValueError("unknown symptom")
        return sorted(set(v))


def case_out(c: CropCase) -> dict:
    card = doctor.CONDITIONS.get(c.condition or "")
    show = c.status != "review"  # an unconfirmed guess is not advice
    return {"id": c.id, "farmer": {"id": c.farmer_id, "name": c.farmer.name, "code": c.farmer.code, "upazila": c.farmer.upazila, "district": c.farmer.district},
            "crop": c.crop, "symptoms": c.symptoms, "note": c.note, "has_photo": bool(c.photo), "photo_issue": c.photo_issue,
            "candidates": c.candidates, "confidence": c.confidence, "status": c.status, "condition": c.condition,
            "condition_en": card[0] if card else None, "condition_bn": card[1] if card else None, "urgent": bool(card and card[4]),
            "steps_en": doctor.first_steps(c.condition, "en") if show else "", "steps_bn": doctor.first_steps(c.condition, "bn") if show else "",
            "answer": c.answer, "created_at": c.created_at}


def create_case(db: Session, user: User, body: CaseIn) -> CropCase:
    f = get_farmer(db, user, body.farmer_id)
    ranked, conf = doctor.triage(body.crop, body.symptoms)
    c = CropCase(tenant_id=user.tenant_id, farmer=f, crop=body.crop, symptoms=body.symptoms, note=body.note, candidates=ranked,
                 confidence=conf, condition=ranked[0]["id"] if ranked else None, created_by=user.id,
                 status="advised" if conf >= doctor.REVIEW_BELOW else "review")
    db.add(c)
    db.flush()
    audit.record(db, user, "case.opened", "case", c.id, {"farmer": f.code, "crop": c.crop, "likely": c.condition, "confidence": conf})
    return c


@router.get("/catalogue")
def catalogue(_: User = Depends(roles(HQ, OFFICER, AGRONOMIST))):
    used = {crop: sorted({s for c in doctor.CONDITIONS.values() if crop in c[2] for s in c[3]}) for crop in doctor.CROPS}
    return {"crops": [{"id": k, "en": e, "bn": b, "symptoms": used[k]} for k, (e, b) in doctor.CROPS.items()],
            "symptoms": {k: {"en": e, "bn": b} for k, (e, b) in doctor.SYMPTOMS.items()},
            "conditions": [{"id": k, "en": c[0], "bn": c[1], "crops": c[2], "steps_en": c[5], "steps_bn": c[6]} for k, c in doctor.CONDITIONS.items()]}


@router.get("")
def list_cases(status: str = "", user: User = Depends(roles(HQ, OFFICER, AGRONOMIST)), db: Session = Depends(get_db)):
    q = select(CropCase).join(Farmer).where(CropCase.tenant_id == user.tenant_id)
    if user.role == OFFICER:
        q = q.where(Farmer.upazila == user.scope)
    if status:
        q = q.where(CropCase.status == status)
    return [case_out(c) for c in db.scalars(q.order_by(CropCase.created_at.desc()).limit(100))]


@router.post("", status_code=201)
def open_case(body: CaseIn, user: User = Depends(roles(HQ, OFFICER)), db: Session = Depends(get_db)):
    c = create_case(db, user, body)
    db.commit()
    return case_out(c)


def _case(db: Session, user: User, case_id: str) -> CropCase:
    c = db.scalar(select(CropCase).where(CropCase.id == case_id, CropCase.tenant_id == user.tenant_id))
    if not c or (user.role == OFFICER and c.farmer.upazila != user.scope):
        raise HTTPException(404, "Case not found.")
    return c


@router.post("/{case_id}/photo")
def add_photo(case_id: str, photo: UploadFile = File(), user: User = Depends(roles(HQ, OFFICER)), db: Session = Depends(get_db)):
    c = _case(db, user, case_id)
    c.photo = save_image(photo)
    c.photo_issue = doctor.photo_issue(path_of(c.photo))
    db.commit()
    return case_out(c)


@router.get("/{case_id}/photo")
def photo(case_id: str, user: User = Depends(roles(HQ, OFFICER, AGRONOMIST)), db: Session = Depends(get_db)):
    return FileResponse(path_of(_case(db, user, case_id).photo or ""), media_type="image/jpeg")


class AnswerIn(BaseModel):
    condition: str | None = None
    answer: str = Field(min_length=5, max_length=1500)
    notify: bool = True


@router.post("/{case_id}/answer")
def answer(case_id: str, body: AnswerIn, user: User = Depends(roles(AGRONOMIST)), db: Session = Depends(get_db)):
    c = _case(db, user, case_id)
    if body.condition and body.condition not in doctor.CONDITIONS:
        raise HTTPException(422, "Unknown condition.")
    c.condition, c.answer, c.answered_by, c.status = body.condition, body.answer, user.id, "closed"
    out = [sms.queue(db, user.tenant_id, new_id(), "advice", c.farmer.phone, f"AgriConnect: {body.answer}")] if body.notify else []
    audit.record(db, user, "case.answered", "case", c.id, {"condition": body.condition, "answer": body.answer})
    db.commit()
    sms.deliver(db, out)
    return case_out(c)
