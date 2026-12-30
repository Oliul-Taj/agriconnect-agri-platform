# AgriConnect: Farmer Support Platform (Prototype)

![Python](https://img.shields.io/badge/Python-3-3776AB?logo=python&logoColor=white)
![Flask](https://img.shields.io/badge/Backend-Flask-000000?logo=flask)
![SQLite](https://img.shields.io/badge/Database-SQLite-003B57?logo=sqlite)
![FastAPI](https://img.shields.io/badge/v2%20Backend-FastAPI-009688?logo=fastapi&logoColor=white)
![React](https://img.shields.io/badge/v2%20Frontend-React%20%2B%20TypeScript-61DAFB?logo=react&logoColor=black)

AgriConnect is a prototype for a unified digital agriculture platform in Bangladesh, where farmer records, input subsidies, and extension advice remain largely paper-based and fragmented across offices. It registers farmers against their national ID, lets agriculture officers allocate inputs against crop targets, records every allocation in an audit ledger, sends SMS broadcasts, and exposes a crop disease diagnosis endpoint. I built the working Flask prototype and wrote the technical proposal around it.

Built in June–July 2026.

## Status and comparison

- **Status:** Local prototype (`v1` Flask and `v2` FastAPI/React); not deployed to a public URL.
- **Collaboration:** Collaboration is invited — open an issue or pull request, or reach out via my [GitHub profile](https://github.com/Oliul-Taj).
- **Comparison:** Compared to farm-management logs like [farmOS](https://farmos.org/) or advisory video networks like [Digital Green](https://digitalgreen.org/), AgriConnect ties NID-based farmer registration directly to HMAC-signed subsidy vouchers, an audit-logged allocation ledger, SMS broadcasts, and offline symptom triage.
- **Measured benchmark:** Running `v2/backend/app/services/crop_doctor.py` (`triage`) together with `geo.py` (`area_decimal`) via [`benchmarks/bench_crop_triage.py`](benchmarks/bench_crop_triage.py) evaluates 5,000 farmer submissions in 36.00 ms (138.9k cases/s, 7.2 µs/case) locally without external inference calls.

![AgriConnect v2 crop triage benchmark](assets/benchmark-crop-triage.png)

## v2 Application (`v2/`)

The full-stack v2 implementation is in [`v2/`](v2/): a FastAPI backend and React + TypeScript frontend covering farmer registration, audited input vouchers with dealer PIN redemption, crop triage, SMS alerts, and Bangla/English support.

```bash
cd v2
./setup.sh            # local dev run (or: docker compose up --build)
```

Details, demo roles, and architecture notes are in [`v2/README.md`](v2/README.md) and [`v2/DEVELOPMENT_PLAN.md`](v2/DEVELOPMENT_PLAN.md).

## The problem it targets
- **Data silos:** no real-time link between the Ministry of Agriculture, upazila agriculture officers, and smallholder farmers, leaving yield and trade data delayed in paper reports.
- **Late outbreak response:** pests and crop diseases are often detected only after major crop loss.
- **Subsidy leakage:** fertilizer, seed, and cash support are hard to trace without a ledger tying each allocation to a farmer's national ID.

## Planned system
The proposal describes three parts: a ministry GIS dashboard for national crop figures and alerts, an upazila officer portal for verifying farmers, allocating subsidised inputs and sending advisories, and a farmer mobile app where farmers register with their NID and submit leaf photos or local-dialect voice notes for AI crop diagnosis. The working prototype is a Flask app with a web dashboard covering registration, allocation, the audit ledger, SMS broadcast, and diagnosis.

## Prototype API
| Area | Endpoints |
|---|---|
| Farmer registration with NID check | `POST /api/porichoy/validate`, `POST /api/farmers/register` |
| Officers and ministry users | `/api/agriculture-officers`, `/api/ministry-users` |
| Crop targets and input allocation | `/api/crop-targets`, `POST /api/allocations` |
| Hash-chained audit log | `/api/audit-ledger` |
| SMS broadcast to farmers | `POST /api/broadcast` |
| Crop disease diagnosis | `POST /api/diagnose` |

## Architecture notes
- Flask application split into separate services for AI diagnosis, audit ledger, national ID validation, and SMS.
- SQLite database for the prototype with a setup script that initializes and seeds demo data.
- ID validation, SMS, and diagnosis services are stubbed in the prototype; production would connect to the national ID (Porichoy) and SMS gateway APIs.

## Diagrams
| Diagnostic pipeline | Deployment roadmap |
|---|---|
| ![](images/diagnostic-pipeline.png) | ![](images/deployment-roadmap.png) |

The roadmap covers discovery and prototype (months 1–2), a regional pilot in three districts (months 3–5), security hardening and government API integration (months 6–8), and rollout across all 64 districts (months 9–12).

## Tech stack
Python, Flask, SQLite.

## Repository structure
```text
├── images/
│   ├── diagnostic-pipeline.png
│   └── deployment-roadmap.png
├── v2/                         # FastAPI + React/TypeScript v2 application
├── .github/workflows/          # CI workflow for v2
└── README.md
```
