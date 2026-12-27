"""SMS outbox with an adapter seam for a BTRC-licensed aggregator.

Set AGRI_SMS_URL and AGRI_SMS_TOKEN to send for real (JSON POST: to, text). Without them every
message is stored as ``simulated`` and nothing leaves the server.
"""
from __future__ import annotations

import json
import logging
import os
import urllib.request

from sqlalchemy.orm import Session

from app.models import Sms

log = logging.getLogger(__name__)
_GSM = set("@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà")
_GSM_EXT = set("^{}\\[~]|€")


def segments(text: str) -> int:
    """How many SMS the network bills. Any Bangla letter switches to 70-character Unicode parts."""
    if all(c in _GSM or c in _GSM_EXT for c in text):
        n, one, many = sum(2 if c in _GSM_EXT else 1 for c in text), 160, 153
    else:
        n, one, many = len(text.encode("utf-16-be")) // 2, 70, 67
    return 1 if n <= one else -(-n // many)


def live() -> bool:
    return bool(os.getenv("AGRI_SMS_URL") and os.getenv("AGRI_SMS_TOKEN"))


def queue(db: Session, tenant_id: str, batch: str, kind: str, phone: str, body: str) -> Sms:
    m = Sms(tenant_id=tenant_id, batch=batch, kind=kind, phone=phone, body=body, segments=segments(body),
            status="queued" if live() else "simulated")
    db.add(m)
    return m


def deliver(db: Session, messages: list[Sms]) -> None:
    """Called after commit, so a gateway fault never rolls back the business change."""
    if not live():
        return
    for m in messages:
        req = urllib.request.Request(
            os.environ["AGRI_SMS_URL"], json.dumps({"to": m.phone, "text": m.body}).encode(),
            {"Content-Type": "application/json", "Authorization": f"Bearer {os.environ['AGRI_SMS_TOKEN']}"})
        try:
            with urllib.request.urlopen(req, timeout=8) as r:
                m.status = "sent" if r.status < 300 else "failed"
        except OSError:
            log.exception("sms delivery failed")
            m.status = "failed"
    db.commit()
