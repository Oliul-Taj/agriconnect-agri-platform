"""Demo data. The first three farmers, officers and targets come from the v1 prototype; the rest is synthetic."""
from __future__ import annotations

import random
from datetime import timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core import audit
from app.core.accounts import Tenant, User
from app.core.bootstrap import demo_users, ensure_admin
from app.core.config import get_settings
from app.core.crypto import blind_index
from app.core.database import utcnow
from app.models import CropCase, CropTarget, Farmer, Programme, Redemption, Stock, Voucher
from app.routers.vouchers import ALPHABET, _pin_hash
from app.services.crop_doctor import REVIEW_BELOW, triage
from app.services.geo import area_decimal

SANDBOX_PASSWORD = "AgriV2!2026"
SANDBOX_ACCOUNTS = [
    {"email": "hq@agriconnect.demo", "label_en": "HQ manager", "label_bn": "প্রধান কার্যালয়"},
    {"email": "officer@agriconnect.demo", "label_en": "Field officer, Trishal", "label_bn": "মাঠ কর্মকর্তা, ত্রিশাল"},
    {"email": "dealer@agriconnect.demo", "label_en": "Input dealer", "label_bn": "ডিলার"},
    {"email": "agronomist@agriconnect.demo", "label_en": "Agronomist", "label_bn": "কৃষিবিদ"},
    {"email": "donor@agriconnect.demo", "label_en": "Donor (read only)", "label_bn": "দাতা (শুধু দেখা)"},
]
_PEOPLE = {
    "hq@agriconnect.demo": {"full_name": "Farhana Akhter", "role": "hq"},
    "officer@agriconnect.demo": {"full_name": "Kazi Rashedul Islam", "role": "officer", "scope": "Trishal", "lang": "bn"},
    "dealer@agriconnect.demo": {"full_name": "Trishal Krishi Bhandar", "role": "dealer", "scope": "Trishal", "lang": "bn"},
    "agronomist@agriconnect.demo": {"full_name": "Dr. Masud Alam", "role": "agronomist"},
    "donor@agriconnect.demo": {"full_name": "Programme Auditor", "role": "donor"},
}
_AREAS = [("Mymensingh", "Trishal", 90.40, 24.55, "rice", 16), ("Bogra", "Sariakandi", 89.57, 24.88, "jute", 10),
          ("Munshiganj", "Sirajdikhan", 90.30, 23.55, "potato", 10), ("Rajshahi", "Paba", 88.62, 24.45, "mango", 6),
          ("Jessore", "Jhikargacha", 89.10, 23.10, "brinjal", 6), ("Rangpur", "Pirganj", 89.38, 25.42, "potato", 6)]
_NAMES = ["Abul Kashem", "Mst. Amena Begum", "Abdul Latif", "Rokeya Khatun", "Shafiqul Islam", "Jahanara Begum", "Nurul Haque",
          "Hasina Akter", "Mokbul Hossain", "Salma Khatun", "Delwar Mia", "Fatema Begum", "Rafiqul Islam", "Morjina Begum",
          "Sirajul Islam", "Anwara Begum", "Babul Mia", "Kohinoor Begum"]


def seed(db: Session) -> None:
    ensure_admin(db, "hq", "AgriConnect")
    if not get_settings().SANDBOX or db.scalar(select(User.id).limit(1)):
        return
    rng, now = random.Random(2026), utcnow()
    tenant = Tenant(name="AgriConnect Pilot")
    db.add(tenant)
    db.flush()
    u = demo_users(db, tenant.id, SANDBOX_ACCOUNTS, SANDBOX_PASSWORD, _PEOPLE)
    hq, officer, dealer = u["hq@agriconnect.demo"], u["officer@agriconnect.demo"], u["dealer@agriconnect.demo"]

    farmers: list[Farmer] = []
    for district, upazila, lng, lat, crop, count in _AREAS:
        for i in range(count):
            n = len(farmers)
            x, y, half = lng + rng.uniform(-.05, .05), lat + rng.uniform(-.05, .05), rng.uniform(.0002, .0005)
            plot = [[x, y], [x + half * 2, y], [x + half * 2, y + half], [x, y + half * 1.1]] if rng.random() < .7 else None
            measured = round(area_decimal(plot), 1) if plot else None
            nid, phone = f"{1960 + n % 40}{rng.randrange(10**12, 10**13)}", f"+88017{rng.randrange(10**7, 10**8)}"
            if upazila == "Paba" and i < 3:
                phone = "+8801711000111"  # shared phone: shows up as a risk signal
            f = Farmer(tenant_id=tenant.id, code=f"AC-{20260100 + n}", name=_NAMES[n % len(_NAMES)], nid=nid, nid_index=blind_index(nid),
                       phone=phone, phone_index=blind_index(phone), district=district, upazila=upazila, village=f"Village {i % 4 + 1}", crop=crop,
                       land_decimal=round((measured or rng.uniform(30, 200)) * (1.6 if n in (4, 22) and measured else 1), 1), plot=plot,
                       plot_decimal=measured, consent_at=now, created_by=officer.id, created_at=now - timedelta(days=60 - n))
            farmers.append(f)
    db.add_all(farmers)

    progs = [
        Programme(tenant_id=tenant.id, name="Boro season urea support", name_bn="বোরো মৌসুমের ইউরিয়া সহায়তা", item="Urea", unit="kg",
                  unit_value_bdt=27, total_qty=3000, max_per_farmer=50, ends_on=(now + timedelta(days=75)).date()),
        Programme(tenant_id=tenant.id, name="Rabi seed package", name_bn="রবি বীজ প্যাকেজ", item="Certified seed", unit="kg",
                  unit_value_bdt=60, total_qty=800, max_per_farmer=20, ends_on=(now + timedelta(days=40)).date())]
    db.add_all(progs)
    db.add_all([Stock(dealer_id=dealer.id, item="Urea", qty=640), Stock(dealer_id=dealer.id, item="Certified seed", qty=90)])
    db.flush()

    for i, f in enumerate(farmers[:40]):
        p = progs[1] if i % 3 == 2 else progs[0]
        qty = p.max_per_farmer
        status = "pending" if i % 8 == 0 else "issued" if i % 4 == 1 else "part_redeemed" if i % 11 == 3 else "redeemed"
        got = {"redeemed": qty, "part_redeemed": qty / 2}.get(status, 0)
        v = Voucher(tenant_id=tenant.id, code="".join(rng.choice(ALPHABET) for _ in range(8)), programme=p, farmer=f, qty=qty, redeemed_qty=got,
                    status=status, requested_by=officer.id, decided_by=None if status == "pending" else hq.id, created_at=now - timedelta(days=20, hours=i))
        if i == 1:
            v.code = "DEMQ2468"  # known voucher for trying the dealer counter: PIN 2468
        db.add(v)
        db.flush()
        audit.record(db, officer, "voucher.requested", "voucher", v.code, {"farmer": f.code, "item": p.item, "qty": qty})
        if status != "pending":
            v.pin_hash, v.issued_at = _pin_hash(v.id, "2468"), now - timedelta(days=18)
            audit.record(db, hq, "voucher.approved", "voucher", v.code, {"farmer": f.code, "qty": qty, "note": ""})
        p.committed_qty += qty
        if got:
            e = audit.record(db, dealer, "voucher.redeemed", "voucher", v.code, {"farmer": f.code, "item": p.item, "qty": got, "left": qty - got})
            db.add(Redemption(id=f"seed-{i:04d}", tenant_id=tenant.id, voucher=v, dealer_id=dealer.id, qty=got,
                              at=now - timedelta(days=16 - i % 14, hours=i), audit_hash=e.hash))

    for idx, syms, ago in [(0, ["spindle_spots", "neck_rot"], 2), (2, ["spindle_spots", "neck_rot", "cool_wet"], 3), (5, ["spindle_spots", "neck_rot"], 4),
                           (27, ["dark_wet_patches"], 1), (28, ["dark_wet_patches", "ring_spots"], 1), (17, ["stem_black"], 6), (44, ["holes_in_fruit"], 1)]:
        f = farmers[idx]
        ranked, conf = triage(f.crop, syms)
        db.add(CropCase(tenant_id=tenant.id, farmer=f, crop=f.crop, symptoms=syms, candidates=ranked, confidence=conf,
                        condition=ranked[0]["id"] if ranked else None, status="advised" if conf >= REVIEW_BELOW else "review",
                        created_by=officer.id, created_at=now - timedelta(days=ago)))
    for crop, season, district, target, actual, cost, price in [("Rice (Boro)", "Boro", "Mymensingh", 150000, 162000, 22.5, 28),
                                                               ("Jute", "Kharif-1", "Bogra", 45000, 41850, 52, 60), ("Potato", "Rabi", "Munshiganj", 320000, 352000, 8.5, 14)]:
        db.add(CropTarget(tenant_id=tenant.id, crop=crop, season=season, district=district, target_mt=target, actual_mt=actual, cost_bdt=cost, price_bdt=price))
    audit.make_checkpoint(db)
    db.commit()
