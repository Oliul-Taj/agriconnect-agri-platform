"""Append-only SHA-256 hash chain with Ed25519-signed checkpoints.

A plain hash chain can be rewritten end to end by anyone with database access. Signed
checkpoints close that gap: publish or e-mail them and history before them is fixed.
"""
from __future__ import annotations

import hashlib
import json
from typing import Any, Optional

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.core.accounts import AuditCheckpoint, AuditEvent, ChainHead, User
from app.core.crypto import checkpoint_ok, sign_checkpoint
from app.core.database import utcnow

GENESIS = "0" * 64


def _digest(e: AuditEvent) -> str:
    body = json.dumps(
        [e.seq, e.at, e.tenant_id, e.actor_id, e.actor, e.action, e.entity, e.entity_id, e.detail, e.prev_hash],
        ensure_ascii=False,
        separators=(",", ":"),
    )
    return hashlib.sha256(body.encode()).hexdigest()


def lock(db: Session) -> None:
    """Serialises a check-then-write section across requests until the transaction ends."""
    if not db.execute(update(ChainHead).where(ChainHead.id == 1).values(seq=ChainHead.seq)).rowcount:
        db.add(ChainHead(id=1, seq=0, hash=GENESIS))
        db.flush()


def record(
    db: Session, user: Optional[User], action: str, entity: str, entity_id: str,
    detail: dict[str, Any] | None = None, tenant_id: str | None = None,
) -> AuditEvent:
    """Adds an event to the caller's transaction, so the change and its log commit together."""
    db.flush()
    if not db.execute(update(ChainHead).where(ChainHead.id == 1).values(seq=ChainHead.seq + 1)).rowcount:
        db.add(ChainHead(id=1, seq=1, hash=GENESIS))
        db.flush()
    seq, prev = db.execute(select(ChainHead.seq, ChainHead.hash).where(ChainHead.id == 1)).one()
    e = AuditEvent(
        seq=seq, at=utcnow().isoformat(), tenant_id=tenant_id or (user.tenant_id if user else None),
        actor_id=user.id if user else None, actor=f"{user.full_name} ({user.role})" if user else "system",
        action=action, entity=entity, entity_id=entity_id,
        detail=json.dumps(detail or {}, ensure_ascii=False, sort_keys=True, default=str), prev_hash=prev,
    )
    e.hash = _digest(e)
    db.add(e)
    db.execute(update(ChainHead).where(ChainHead.id == 1).values(hash=e.hash))
    db.flush()
    return e


def make_checkpoint(db: Session) -> Optional[AuditCheckpoint]:
    head = db.get(ChainHead, 1, populate_existing=True)
    if not head:
        return None
    existing = db.get(AuditCheckpoint, head.seq)
    if existing:
        return existing
    cp = AuditCheckpoint(seq=head.seq, hash=head.hash, signature=sign_checkpoint(f"{head.seq}:{head.hash}"))
    db.add(cp)
    db.flush()
    return cp


def verify_chain(db: Session) -> dict[str, Any]:
    marks = {c.seq: c for c in db.scalars(select(AuditCheckpoint))}
    prev, count = GENESIS, 0

    def bad(seq: int, why: str) -> dict[str, Any]:
        return {"valid": False, "checked": count, "broken_at": seq, "reason": why, "checkpoints": len(marks)}

    for e in db.scalars(select(AuditEvent).order_by(AuditEvent.seq)).yield_per(500):
        if e.seq != count + 1:
            return bad(count + 1, "record missing")
        if e.prev_hash != prev or _digest(e) != e.hash:
            return bad(e.seq, "record altered")
        cp = marks.get(e.seq)
        if cp and (cp.hash != e.hash or not checkpoint_ok(f"{cp.seq}:{cp.hash}", cp.signature)):
            return bad(e.seq, "history rewritten before a signed checkpoint")
        prev, count = e.hash, e.seq
    head = db.get(ChainHead, 1, populate_existing=True)
    if (head and head.seq != count) or (marks and max(marks) > count):
        return bad(count + 1, "latest records removed")
    return {"valid": True, "checked": count, "broken_at": None, "reason": None, "head": prev, "checkpoints": len(marks)}
