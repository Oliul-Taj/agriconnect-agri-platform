"""Field encryption, blind indexes, signed tokens and Ed25519 checkpoint signatures."""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import time
from typing import Any, Optional

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
from sqlalchemy import Text, TypeDecorator

from app.core.config import get_settings


def _derive(purpose: str, secret: str) -> bytes:
    """One secret, independent keys per purpose."""
    return hmac.new(secret.encode(), f"v2/{purpose}".encode(), hashlib.sha256).digest()


def _b64(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).decode().rstrip("=")


def _unb64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def encrypt(plaintext: Optional[str]) -> Optional[str]:
    if plaintext is None:
        return None
    nonce = os.urandom(12)
    key = _derive("field", get_settings().FIELD_KEY)
    return "v2gcm:" + _b64(nonce + AESGCM(key).encrypt(nonce, plaintext.encode(), None))


def decrypt(token: Optional[str]) -> Optional[str]:
    if token is None:
        return None
    raw = _unb64(token.removeprefix("v2gcm:"))
    key = _derive("field", get_settings().FIELD_KEY)
    return AESGCM(key).decrypt(raw[:12], raw[12:], None).decode()


class EncryptedText(TypeDecorator):
    """AES-256-GCM at rest; plain ``str`` in Python. Not searchable: pair with ``blind_index``."""

    impl = Text
    cache_ok = True

    def process_bind_param(self, value, dialect):
        return encrypt(value)

    def process_result_value(self, value, dialect):
        return decrypt(value)


def blind_index(value: str) -> str:
    normal = "".join(value.split()).upper()
    return hmac.new(_derive("index", get_settings().FIELD_KEY), normal.encode(), hashlib.sha256).hexdigest()


def sign_token(kind: str, payload: dict[str, Any], ttl_seconds: int | None = None) -> str:
    body = dict(payload)
    if ttl_seconds:
        body["exp"] = int(time.time()) + ttl_seconds
    b = _b64(json.dumps(body, separators=(",", ":"), sort_keys=True).encode())
    sig = hmac.new(_derive(f"token/{kind}", get_settings().SIGNING_SECRET), b.encode(), hashlib.sha256).digest()
    return f"{kind}.{b}.{_b64(sig[:16])}"


def verify_token(kind: str, token: str) -> Optional[dict[str, Any]]:
    try:
        k, b, sig = token.strip().split(".")
        want = hmac.new(_derive(f"token/{kind}", get_settings().SIGNING_SECRET), b.encode(), hashlib.sha256).digest()
        if k != kind or not hmac.compare_digest(_unb64(sig), want[:16]):
            return None
        body = json.loads(_unb64(b))
        if "exp" in body and body["exp"] < time.time():
            return None
        return body
    except (ValueError, json.JSONDecodeError):
        return None


def _signing_key() -> Ed25519PrivateKey:
    return Ed25519PrivateKey.from_private_bytes(_derive("checkpoint", get_settings().SIGNING_SECRET))


def public_key_hex() -> str:
    return _signing_key().public_key().public_bytes(Encoding.Raw, PublicFormat.Raw).hex()


def sign_checkpoint(message: str) -> str:
    return _signing_key().sign(message.encode()).hex()


def checkpoint_ok(message: str, signature: str) -> bool:
    try:
        _signing_key().public_key().verify(bytes.fromhex(signature), message.encode())
        return True
    except (InvalidSignature, ValueError):
        return False


def mask(value: Optional[str], show: int = 4) -> str:
    return "" if not value else "•" * max(0, len(value) - show) + value[-show:]
