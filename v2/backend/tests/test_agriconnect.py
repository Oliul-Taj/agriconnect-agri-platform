from __future__ import annotations

import io
import uuid
from concurrent.futures import ThreadPoolExecutor

import pytest
from PIL import Image

from app.services.crop_doctor import triage
from app.services.geo import area_decimal
from app.services.sms import segments

API = "/api/v1"
HQ, OFF, DEAL, AGR, DON = (f"{x}@agriconnect.demo" for x in ("hq", "officer", "dealer", "agronomist", "donor"))


def farmer(**kw):
    n = uuid.uuid4().int
    return {"name": "Test Farmer", "nid": str(n)[:17], "phone": f"017{str(n)[:8]}", "district": "Mymensingh", "upazila": "Trishal",
            "village": "Kanthal", "crop": "rice", "land_decimal": 50, "consent": True, **kw}


def new_farmer(client, h):
    return client.post(f"{API}/farmers", json=farmer(), headers=h).json()


def issue(client, login, qty=50):
    f = new_farmer(client, login(OFF))
    p = next(x for x in client.get(f"{API}/programmes", headers=login(OFF)).json() if x["item"] == "Urea")
    v = client.post(f"{API}/vouchers", json={"farmer_id": f["id"], "programme_id": p["id"], "qty": qty}, headers=login(OFF)).json()
    return client.post(f"{API}/vouchers/{v['id']}/decision", json={"approve": True}, headers=login(HQ)).json()


def redeem(client, h, code, pin, qty, rid=None):
    return client.post(f"{API}/dealer/redeem", json={"request_id": rid or uuid.uuid4().hex, "code": code, "pin": pin, "qty": qty}, headers=h)


def test_units():
    assert segments("a" * 160) == 1 and segments("a" * 161) == 2
    assert segments("ক" * 70) == 1 and segments("ক" * 71) == 2
    side = 0.001  # ~102.0 m x 111.2 m near 23.5N
    got = area_decimal([[90, 23.5], [90 + side, 23.5], [90 + side, 23.5 + side], [90, 23.5 + side]])
    assert got == pytest.approx(101.97 * 111.19 / 40.4686, rel=0.01)


def test_triage_is_cautious():
    top, conf = triage("rice", ["spindle_spots", "neck_rot"])
    assert top[0]["id"] == "rice_blast" and conf >= 0.75
    assert triage("rice", ["stunted"])[1] < 0.75
    assert triage("mango", ["stunted"]) == ([], 0.0)


def test_registration_rules(client, login):
    h, body = login(OFF), farmer()
    r = client.post(f"{API}/farmers", json=body, headers=h)
    assert r.status_code == 201 and body["nid"] not in r.text
    assert client.post(f"{API}/farmers", json={**farmer(), "nid": body["nid"]}, headers=h).status_code == 409
    assert client.post(f"{API}/farmers", json=farmer(consent=False), headers=h).status_code == 422
    assert client.post(f"{API}/farmers", json=farmer(upazila="Paba"), headers=h).status_code == 403
    assert client.post(f"{API}/farmers", json=farmer(phone="123"), headers=h).status_code == 422
    assert client.post(f"{API}/farmers", json=farmer(phone="০১৭১২৩৪৫৬৭৮"), headers=h).status_code == 201
    assert client.get(f"{API}/farmers?q={body['nid']}", headers=h).json()["total"] == 1


def test_officer_sees_only_own_upazila(client, login):
    assert {f["upazila"] for f in client.get(f"{API}/farmers?limit=200", headers=login(OFF)).json()["items"]} == {"Trishal"}
    other = next(f for f in client.get(f"{API}/farmers?limit=200", headers=login(HQ)).json()["items"] if f["upazila"] != "Trishal")
    assert client.get(f"{API}/farmers/{other['id']}", headers=login(OFF)).status_code == 404


def test_role_walls(client, login):
    assert client.get(f"{API}/farmers", headers=login(DEAL)).status_code == 403
    assert client.get(f"{API}/farmers", headers=login(DON)).status_code == 403
    assert client.post(f"{API}/audit/checkpoint", headers=login(DON)).status_code == 403
    assert client.get(f"{API}/audit", headers=login(OFF)).status_code == 403


def test_voucher_lifecycle(client, login):
    v = issue(client, login)
    d = login(DEAL)
    look = client.post(f"{API}/dealer/lookup", json={"code": v["code"]}, headers=d).json()
    assert look["remaining"] == 50 and not {"nid", "phone", "land_decimal"} & set(look)
    assert redeem(client, d, v["code"], "0000" if v["sandbox_pin"] != "0000" else "1111", 10).status_code == 403
    rid = uuid.uuid4().hex
    first = redeem(client, d, v["code"], v["sandbox_pin"], 20, rid).json()
    assert first["remaining"] == 30
    assert redeem(client, d, v["code"], v["sandbox_pin"], 20, rid).json()["remaining"] == 30  # retry is harmless
    assert redeem(client, d, v["code"], v["sandbox_pin"], 31).status_code == 409
    assert redeem(client, d, v["code"], v["sandbox_pin"], 30).json()["remaining"] == 0
    assert redeem(client, d, v["code"], v["sandbox_pin"], 1).status_code == 409
    assert client.post(f"{API}/audit/verify", headers=login(DON)).json()["valid"]


def test_parallel_redemption_cannot_overdraw(client, login):
    v, d = issue(client, login), login(DEAL)
    with ThreadPoolExecutor(6) as pool:
        codes = list(pool.map(lambda _: redeem(client, d, v["code"], v["sandbox_pin"], 20).status_code, range(6)))
    assert codes.count(200) == 2 and set(codes) == {200, 409}
    assert client.post(f"{API}/audit/verify", headers=login(HQ)).json()["valid"]


def test_limits_and_two_person_rule(client, login):
    f = new_farmer(client, login(OFF))
    p = next(x for x in client.get(f"{API}/programmes", headers=login(OFF)).json() if x["item"] == "Urea")
    over = {"farmer_id": f["id"], "programme_id": p["id"], "qty": 51}
    assert client.post(f"{API}/vouchers", json=over, headers=login(OFF)).status_code == 409
    v = client.post(f"{API}/vouchers", json={**over, "qty": 10}, headers=login(HQ)).json()
    assert client.post(f"{API}/vouchers/{v['id']}/decision", json={"approve": True}, headers=login(HQ)).status_code == 403


def test_pin_lock_and_fake_qr(client, login):
    v, d = issue(client, login), login(DEAL)
    wrong = "0000" if v["sandbox_pin"] != "0000" else "1111"
    assert [redeem(client, d, v["code"], wrong, 1).status_code for _ in range(5)] == [403] * 5
    assert redeem(client, d, v["code"], v["sandbox_pin"], 1).status_code == 423
    assert client.post(f"{API}/dealer/lookup", json={"code": "AGV.eyJjIjoiWCJ9.AAAA"}, headers=d).status_code == 400
    assert any(r["kind"] == "pin" and r["title"] == v["code"] for r in client.get(f"{API}/risk", headers=login(HQ)).json())


def test_offline_sync(client, login):
    h, fid = login(OFF), uuid.uuid4().hex
    ops = [{"id": fid, "type": "farmer.create", "data": farmer()},
           {"id": uuid.uuid4().hex, "type": "case.create", "data": {"farmer_id": fid, "crop": "rice", "symptoms": ["hopper_burn", "insects_at_base"]}},
           {"id": uuid.uuid4().hex, "type": "farmer.create", "data": farmer(nid="12")}]
    a = client.post(f"{API}/sync", json={"ops": ops}, headers=h).json()["results"]
    assert [x["status"] for x in a] == ["applied", "applied", "rejected"]
    before = client.get(f"{API}/farmers", headers=h).json()["total"]
    b = client.post(f"{API}/sync", json={"ops": ops[:2]}, headers=h).json()["results"]
    assert b == a[:2] and client.get(f"{API}/farmers", headers=h).json()["total"] == before
    sid = a[0]["server_id"]
    def edit(v, crop):
        return {"ops": [{"id": uuid.uuid4().hex, "type": "farmer.update", "target": sid, "data": {"version": v, "crop": crop}}]}
    assert client.post(f"{API}/sync", json=edit(1, "potato"), headers=h).json()["results"][0]["status"] == "applied"
    assert client.post(f"{API}/sync", json=edit(1, "jute"), headers=h).json()["results"][0]["status"] == "conflict"


def test_uncertain_case_goes_to_agronomist(client, login):
    f = new_farmer(client, login(OFF))
    c = client.post(f"{API}/cases", json={"farmer_id": f["id"], "crop": "rice", "symptoms": ["cool_wet"]}, headers=login(OFF)).json()
    assert c["status"] == "review" and c["steps_en"] == ""
    img = io.BytesIO()
    Image.new("RGB", (400, 300), (8, 8, 8)).save(img, "PNG")
    up = client.post(f"{API}/cases/{c['id']}/photo", files={"photo": ("a.png", img.getvalue(), "image/png")}, headers=login(OFF))
    assert up.json()["photo_issue"] == "dark"
    assert client.post(f"{API}/cases/{c['id']}/photo", files={"photo": ("a.jpg", b"<script>", "image/jpeg")}, headers=login(OFF)).status_code == 415
    assert client.get(f"{API}/cases/{c['id']}/photo", headers=login(AGR)).headers["content-type"] == "image/jpeg"
    assert client.post(f"{API}/cases/{c['id']}/answer", json={"answer": "Drain the field."}, headers=login(OFF)).status_code == 403
    assert client.post(f"{API}/cases/{c['id']}/answer", json={"answer": "Drain the field."}, headers=login(AGR)).json()["status"] == "closed"


def test_dashboard_risk_broadcast_export(client, login):
    d = client.get(f"{API}/dashboard", headers=login(HQ)).json()
    assert d["farmers"] >= 54 and any(o["condition"] == "rice_blast" for o in d["outbreaks"])
    assert {"phone", "land"} <= {r["kind"] for r in client.get(f"{API}/risk", headers=login(DON)).json()}
    b = {"kind": "weather", "body": "আগামীকাল ভারী বৃষ্টি হতে পারে।", "upazila": "Paba"}
    dry = client.post(f"{API}/broadcasts", json=b, headers=login(HQ)).json()
    assert dry["recipients"] == 4 and not dry["sent"]  # six farmers, three share one phone
    assert client.post(f"{API}/broadcasts", json={**b, "dry_run": False}, headers=login(HQ)).json()["sent"]
    assert "audit_hash" in client.get(f"{API}/export/redemptions.csv", headers=login(DON)).text
