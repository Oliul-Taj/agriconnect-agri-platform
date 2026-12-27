from __future__ import annotations

from datetime import date, datetime
from typing import Optional

from sqlalchemy import JSON, Boolean, Date, Float, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.crypto import EncryptedText
from app.core.database import Base, UTCDateTime, new_id, utcnow


class Farmer(Base):
    __tablename__ = "farmers"
    __table_args__ = (UniqueConstraint("tenant_id", "nid_index"),)
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    tenant_id: Mapped[str] = mapped_column(ForeignKey("tenants.id"), index=True)
    code: Mapped[str] = mapped_column(String(20), unique=True)
    name: Mapped[str] = mapped_column(String(160))
    nid: Mapped[str] = mapped_column(EncryptedText)
    nid_index: Mapped[str] = mapped_column(String(64), index=True)
    phone: Mapped[str] = mapped_column(EncryptedText)
    phone_index: Mapped[str] = mapped_column(String(64), index=True)
    district: Mapped[str] = mapped_column(String(80), index=True)
    upazila: Mapped[str] = mapped_column(String(80), index=True)
    village: Mapped[str] = mapped_column(String(120), default="")
    crop: Mapped[str] = mapped_column(String(40), index=True)
    land_decimal: Mapped[float] = mapped_column(Float, default=0)
    plot: Mapped[Optional[list]] = mapped_column(JSON)  # [[lng, lat], ...]
    plot_decimal: Mapped[Optional[float]] = mapped_column(Float)
    consent_at: Mapped[datetime] = mapped_column(UTCDateTime)
    version: Mapped[int] = mapped_column(Integer, default=1)
    created_by: Mapped[str] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)


class Programme(Base):
    __tablename__ = "programmes"
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    tenant_id: Mapped[str] = mapped_column(ForeignKey("tenants.id"), index=True)
    name: Mapped[str] = mapped_column(String(160))
    name_bn: Mapped[str] = mapped_column(String(160))
    item: Mapped[str] = mapped_column(String(60))
    unit: Mapped[str] = mapped_column(String(10), default="kg")
    unit_value_bdt: Mapped[float] = mapped_column(Float, default=0)
    total_qty: Mapped[float] = mapped_column(Float)
    max_per_farmer: Mapped[float] = mapped_column(Float)
    committed_qty: Mapped[float] = mapped_column(Float, default=0)
    ends_on: Mapped[date] = mapped_column(Date)


class Voucher(Base):
    """pending -> issued -> part_redeemed -> redeemed; or rejected / cancelled."""

    __tablename__ = "vouchers"
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    tenant_id: Mapped[str] = mapped_column(ForeignKey("tenants.id"), index=True)
    code: Mapped[str] = mapped_column(String(12), unique=True, index=True)
    programme_id: Mapped[str] = mapped_column(ForeignKey("programmes.id"), index=True)
    farmer_id: Mapped[str] = mapped_column(ForeignKey("farmers.id"), index=True)
    qty: Mapped[float] = mapped_column(Float)
    redeemed_qty: Mapped[float] = mapped_column(Float, default=0)
    status: Mapped[str] = mapped_column(String(20), default="pending", index=True)
    pin_hash: Mapped[Optional[str]] = mapped_column(String(64))
    pin_failures: Mapped[int] = mapped_column(Integer, default=0)
    requested_by: Mapped[str] = mapped_column(ForeignKey("users.id"))
    decided_by: Mapped[Optional[str]] = mapped_column(ForeignKey("users.id"))
    note: Mapped[str] = mapped_column(String(300), default="")
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    issued_at: Mapped[Optional[datetime]] = mapped_column(UTCDateTime)
    farmer: Mapped[Farmer] = relationship()
    programme: Mapped[Programme] = relationship()


class Stock(Base):
    __tablename__ = "dealer_stock"
    dealer_id: Mapped[str] = mapped_column(ForeignKey("users.id"), primary_key=True)
    item: Mapped[str] = mapped_column(String(60), primary_key=True)
    qty: Mapped[float] = mapped_column(Float, default=0)


class Redemption(Base):
    __tablename__ = "redemptions"
    id: Mapped[str] = mapped_column(String(40), primary_key=True)  # client supplied: retry-safe
    tenant_id: Mapped[str] = mapped_column(ForeignKey("tenants.id"), index=True)
    voucher_id: Mapped[str] = mapped_column(ForeignKey("vouchers.id"), index=True)
    dealer_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    qty: Mapped[float] = mapped_column(Float)
    at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    audit_hash: Mapped[str] = mapped_column(String(64), default="")
    voucher: Mapped[Voucher] = relationship()


class CropCase(Base):
    __tablename__ = "crop_cases"
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    tenant_id: Mapped[str] = mapped_column(ForeignKey("tenants.id"), index=True)
    farmer_id: Mapped[str] = mapped_column(ForeignKey("farmers.id"), index=True)
    crop: Mapped[str] = mapped_column(String(40))
    symptoms: Mapped[list] = mapped_column(JSON)
    note: Mapped[str] = mapped_column(Text, default="")
    photo: Mapped[Optional[str]] = mapped_column(String(60))
    photo_issue: Mapped[Optional[str]] = mapped_column(String(20))
    candidates: Mapped[list] = mapped_column(JSON)
    confidence: Mapped[float] = mapped_column(Float)
    condition: Mapped[Optional[str]] = mapped_column(String(40), index=True)
    status: Mapped[str] = mapped_column(String(20), index=True)  # advised | review | closed
    answer: Mapped[str] = mapped_column(Text, default="")
    answered_by: Mapped[Optional[str]] = mapped_column(ForeignKey("users.id"))
    created_by: Mapped[str] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    farmer: Mapped[Farmer] = relationship()


class Sms(Base):
    __tablename__ = "sms_outbox"
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    tenant_id: Mapped[str] = mapped_column(ForeignKey("tenants.id"), index=True)
    batch: Mapped[str] = mapped_column(String(32), index=True)
    kind: Mapped[str] = mapped_column(String(20))
    phone: Mapped[str] = mapped_column(EncryptedText)
    body: Mapped[str] = mapped_column(EncryptedText)
    segments: Mapped[int] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(12))  # simulated | sent | failed
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)


class Broadcast(Base):
    __tablename__ = "broadcasts"
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    tenant_id: Mapped[str] = mapped_column(ForeignKey("tenants.id"), index=True)
    kind: Mapped[str] = mapped_column(String(20))
    body: Mapped[str] = mapped_column(Text)
    audience: Mapped[str] = mapped_column(String(200))
    recipients: Mapped[int] = mapped_column(Integer)
    segments: Mapped[int] = mapped_column(Integer)
    sent_by: Mapped[str] = mapped_column(String(160))
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)


class CropTarget(Base):
    __tablename__ = "crop_targets"
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    tenant_id: Mapped[str] = mapped_column(ForeignKey("tenants.id"), index=True)
    crop: Mapped[str] = mapped_column(String(40))
    season: Mapped[str] = mapped_column(String(20))
    district: Mapped[str] = mapped_column(String(80))
    target_mt: Mapped[float] = mapped_column(Float)
    actual_mt: Mapped[float] = mapped_column(Float)
    cost_bdt: Mapped[float] = mapped_column(Float)
    price_bdt: Mapped[float] = mapped_column(Float)


class SyncOp(Base):
    """Remembers every offline operation so a repeated sync never applies twice."""

    __tablename__ = "sync_ops"
    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    result: Mapped[dict] = mapped_column(JSON)
    at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
