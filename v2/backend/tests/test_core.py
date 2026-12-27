"""Security behaviour shared by every v2 platform."""
from __future__ import annotations

from sqlalchemy import text

from app.core import audit
from app.core.crypto import blind_index, decrypt, encrypt, sign_token, verify_token
from app.core.database import SessionLocal
from app.core.security import totp_code
from app.seed import SANDBOX_ACCOUNTS, SANDBOX_PASSWORD

API = "/api/v1"
PUBLIC_EXTRA: set[str] = set()
MFA_USER = "agronomist@agriconnect.demo"
ADMIN_USER = "hq@agriconnect.demo"


def test_health(client):
    assert client.get("/healthz").json()["status"] == "ok"
    assert client.get("/readyz").json()["ready"] is True


def test_every_non_public_route_needs_a_login(client):
    public = {"/auth/login", "/auth/refresh", "/auth/logout", "/auth/sandbox", *PUBLIC_EXTRA}
    spec = client.get(f"{API}/openapi.json").json()
    checked = 0
    for path, methods in spec["paths"].items():
        if not path.startswith(API) or path.removeprefix(API) in public:
            continue
        for method in methods:
            r = client.request(method, path.replace("{", "").replace("}", ""))
            assert r.status_code == 401, f"{method} {path} -> {r.status_code}"
            checked += 1
    assert checked > 10


def test_encryption_and_signed_tokens():
    c = encrypt("গোপন 1234")
    assert "1234" not in c and decrypt(c) == "গোপন 1234" and encrypt("x") != encrypt("x")
    assert blind_index("12 34") == blind_index("1234")
    t = sign_token("T1", {"id": "a"})
    assert verify_token("T1", t) == {"id": "a"}
    assert verify_token("T2", t) is None
    assert verify_token("T1", t[:-2] + ("AA" if t[-2:] != "AA" else "BB")) is None


def test_refresh_rotation_and_replay_detection(client):
    creds = {"email": SANDBOX_ACCOUNTS[0]["email"], "password": SANDBOX_PASSWORD}
    first = client.post(f"{API}/auth/login", json=creds).json()["refresh_token"]
    second = client.post(f"{API}/auth/refresh", json={"refresh_token": first}).json()["refresh_token"]
    assert client.post(f"{API}/auth/refresh", json={"refresh_token": first}).status_code == 401
    assert client.post(f"{API}/auth/refresh", json={"refresh_token": second}).status_code == 401


def test_mfa_flow(client):
    creds = {"email": MFA_USER, "password": SANDBOX_PASSWORD}
    h = {"Authorization": f"Bearer {client.post(f'{API}/auth/login', json=creds).json()['access_token']}"}
    secret = client.post(f"{API}/auth/mfa/setup", headers=h).json()["secret"]
    assert client.post(f"{API}/auth/mfa/enable", json={"code": "000000"}, headers=h).status_code == 400
    assert client.post(f"{API}/auth/mfa/enable", json={"code": totp_code(secret)}, headers=h).status_code == 200
    blocked = client.post(f"{API}/auth/login", json=creds)
    assert blocked.status_code == 401 and blocked.json()["detail"]["code"] == "mfa_required"
    assert client.post(f"{API}/auth/login", json={**creds, "code": totp_code(secret)}).status_code == 200
    with SessionLocal() as db:  # leave the demo account as other tests expect it
        db.execute(text("UPDATE users SET totp_enabled = false WHERE email = :e"), {"e": MFA_USER})
        db.commit()


def test_audit_chain_detects_edits_and_rewrites(client):
    with SessionLocal() as db:
        audit.record(db, None, "test.event", "test", "1", {"n": 1})
        audit.make_checkpoint(db)
        db.commit()
        assert audit.verify_chain(db)["valid"]
        # Everything below is rolled back, so later tests still see an intact chain.
        db.execute(text("UPDATE audit_events SET detail='changed' WHERE seq=(SELECT max(seq) FROM audit_events)"))
        assert audit.verify_chain(db)["reason"] == "record altered"
        db.rollback()
        db.execute(text("DELETE FROM audit_events WHERE seq=(SELECT max(seq) FROM audit_events)"))
        assert not audit.verify_chain(db)["valid"]
        db.rollback()
        db.expire_all()
        assert audit.verify_chain(db)["valid"]


def test_team_accounts(client, login):
    from app.roles import STAFF
    from app.seed import SANDBOX_ACCOUNTS as accounts

    h = login(ADMIN_USER)
    role, spec = next(iter(STAFF.items()))
    new = {"full_name": "New Person", "email": "new.person@example.com", "role": role, "scope": "Test" if spec["scope_en"] else None}
    r = client.post(f"{API}/team", json=new, headers=h)
    assert r.status_code == 201, r.text
    assert client.post(f"{API}/team", json=new, headers=h).status_code == 409
    creds = {"email": new["email"], "password": r.json()["password"]}
    t = client.post(f"{API}/auth/login", json=creds).json()
    mine = {"Authorization": f"Bearer {t['access_token']}"}
    assert client.get(f"{API}/team", headers=mine).status_code == 403
    assert client.post(f"{API}/auth/password", json={"current": "wrong", "new": "a-longer-password"}, headers=mine).status_code == 400
    assert client.post(f"{API}/auth/password", json={"current": creds["password"], "new": "a-longer-password"}, headers=mine).status_code == 200
    assert client.post(f"{API}/auth/refresh", json={"refresh_token": t["refresh_token"]}).status_code == 401
    assert client.post(f"{API}/team/{r.json()['id']}/active?on=false", headers=h).json()["is_active"] is False
    assert client.get(f"{API}/auth/me", headers=mine).status_code == 401
    other = next(a["email"] for a in accounts if a["email"] != ADMIN_USER)
    assert client.get(f"{API}/team", headers=login(other)).status_code == 403
