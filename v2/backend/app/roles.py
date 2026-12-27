"""Who administers this product, and the staff roles they can add."""
from sqlalchemy.orm import Session

from app.core.accounts import User

ADMIN = "hq"
STAFF: dict[str, dict] = {
    "officer": {"en": "Field officer", "bn": "মাঠ কর্মকর্তা", "scope_en": "Upazila", "scope_bn": "উপজেলা"},
    "dealer": {"en": "Dealer", "bn": "ডিলার", "scope_en": "Upazila", "scope_bn": "উপজেলা"},
    "agronomist": {"en": "Agronomist", "bn": "কৃষিবিদ", "scope_en": None, "scope_bn": None},
    "donor": {"en": "Donor (read only)", "bn": "দাতা (শুধু দেখা)", "scope_en": None, "scope_bn": None},
    "hq": {"en": "HQ manager", "bn": "প্রধান কার্যালয়", "scope_en": None, "scope_bn": None},
}


def after_create(db: Session, user: User) -> None:
    pass
