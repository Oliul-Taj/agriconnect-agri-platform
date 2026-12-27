# AgriConnect v2: development plan

26 December 2026. Based on `00_assessment/AgriConnect-commercial-assessment.md`.

## Position

Input-traceability software for agribusiness, NGOs and donors. The hash-chained ledger is the main selling point, so v2 is built around the path of one bag: request, second-person approval, voucher, dealer handover, audit.

## What changed from v1

| Area | v1 | v2 |
|---|---|---|
| Access | No login | JWT with rotating refresh tokens, optional TOTP, 5 roles, officers limited to their upazila |
| Ledger | Hash chain, rewritable by a database admin | Hash chain in the same transaction as the change, Ed25519-signed checkpoints, detects edits, gaps, rewrites and truncation |
| Allocation | Free text log entry | Programme quota, per-farmer cap, two-person rule, QR + PIN, partial collection, dealer stock |
| Personal data | Plain text | NID, phone and SMS text AES-256-GCM encrypted; keyed index for duplicate checks; dealer never sees NID or phone |
| Crop help | Two keywords, automatic pesticide advice | Symptom triage with confidence; below 75% goes to an agronomist; never suggests a chemical by itself |
| Field use | Needs signal | Registration and crop reports work offline, replay safely, show conflicts |
| Fraud signals | None | Shared phones, over-declared land, burst redemptions, repeated wrong PINs |
| SMS | Printed to console | Audience and cost preview, Unicode part counting, gateway adapter |

## Structure

```
backend/app/core      config, database, crypto, sessions, audit chain, uploads, app factory
backend/app/routers   farmers, vouchers, crop_cases, ops (dashboard, risk, SMS, sync, audit, export)
backend/app/services  crop_doctor, geo, sms
frontend/src/kit      accessible components, API client, layout
frontend/src/lib      offline queue, labels
frontend/src/pages    one file per area
```

SQLite runs locally; the code uses SQLAlchemy and `docker-compose.yml` runs PostgreSQL 16. Only SQLite has been tested so far.

## Interface decisions

- Bangla by default, with Bangla digits accepted in every number field.
- Near-black on pale straw for reading in sunlight; targets are 44 px or larger.
- Symptoms are ticked, not typed. Advice can be read aloud.
- Tables become labelled lists on phones. The map has a table beside it with the same numbers.
- Text size, high contrast and reduced motion are in the header on every page.

## Not built yet

| Item | Needs |
|---|---|
| Porichoy NID check | Institutional agreement; v2 checks format and duplicates only |
| Leaf-photo disease model | Labelled Bangladeshi leaf photos; v2 checks photo quality and shows it to the agronomist |
| Live SMS, USSD, voice calls | A BTRC-licensed aggregator account |
| bKash / Nagad settlement | Merchant agreements |
| Offline dealer handover | Left out on purpose: two offline dealers could redeem one voucher twice |
| Native Android app, database migrations (Alembic), Redis rate limiting | Next engineering phase |
| Union-level maps, weather and satellite layers | Data sources |

## Before a field pilot

1. An agronomist signs off every card in `services/crop_doctor.py`. The text was written for this build and has not been checked by one.
2. Run the test suite against PostgreSQL and load-test one season's volume.
3. External security test and a PDPA 2026 legal review of consent wording and retention.
4. Try registration and the dealer counter with real officers and dealers on their own phones.
