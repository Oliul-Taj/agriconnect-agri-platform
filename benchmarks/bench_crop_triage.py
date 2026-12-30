"""Reproducible benchmark for AgriConnect v2 offline crop triage + parcel area."""
import json, sys, time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "v2" / "backend"))
from app.services.crop_doctor import triage
from app.services.geo import area_decimal

NS = [100, 500, 1000, 2500, 5000]
RING = [[90.35, 23.81], [90.36, 23.81], [90.36, 23.82], [90.35, 23.82], [90.35, 23.81]]

def run():
    rows = []
    for n in NS:
        t0 = time.perf_counter()
        for _ in range(n):
            triage("rice", ["yellow leaves", "brown spots", "wilting"])
            area_decimal(RING)
        ms = (time.perf_counter() - t0) * 1000.0
        rows.append({"n": n, "ms": round(ms, 2), "rate_per_s": round(n / (ms / 1000.0), 1)})
    print(json.dumps(rows, indent=2))

if __name__ == "__main__":
    run()
