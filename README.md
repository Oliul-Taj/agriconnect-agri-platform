# AgriConnect: Farmer Support Platform (Prototype)

AgriConnect is a prototype for a single digital system for agriculture in Bangladesh, where farmer records, input subsidies and extension advice are still mostly on paper and spread across offices. It registers farmers against their national ID, lets agriculture officers allocate inputs against crop targets, keeps an audit log of every allocation, sends SMS broadcasts, and has a crop disease diagnosis endpoint. I built the working Flask prototype and wrote the technical proposal around it.

Built in June–July 2026.

The source code and the full proposal are not public because this work was done for someone else. This repo only shows what the project does, my part in it and some images.

## The problem it targets
- Data silos: there is no real-time link between the Ministry of Agriculture, upazila agriculture officers and smallholder farmers, so yield and trade figures come from delayed paper reports.
- Late response to outbreaks: pests and crop diseases are often noticed only after a lot of damage.
- Leakage in subsidies: fertilizer, seed and cash support is hard to trace without a ledger that ties each allocation to a farmer's national ID.

## Planned system
The proposal describes three parts: a ministry GIS dashboard for national crop figures and alerts, an upazila officer portal for verifying farmers, allocating subsidised inputs and sending advisories, and a farmer mobile app where farmers register with their NID and send leaf photos or voice notes in local dialects for AI crop diagnosis. The working prototype is a Flask app with a web dashboard that covers registration, allocation, the audit ledger, SMS broadcast and diagnosis.

## What the prototype does
| Area | API |
|---|---|
| Farmer registration with NID check | `POST /api/porichoy/validate`, `POST /api/farmers/register` |
| Officers and ministry users | `/api/agriculture-officers`, `/api/ministry-users` |
| Crop targets and input allocation | `/api/crop-targets`, `POST /api/allocations` |
| Hash-chained audit log | `/api/audit-ledger` |
| SMS broadcast to farmers | `POST /api/broadcast` |
| Crop disease diagnosis | `POST /api/diagnose` |

## Design
- Flask app with a separate service for each concern: AI diagnosis, ledger, national ID check and SMS
- SQLite for the prototype, with a setup script that creates and seeds the database
- The ID, SMS and diagnosis services are stubs for the prototype; in production they would call the national ID (Porichoy) and SMS gateway APIs

## Stack
Python, Flask, SQLite.

## Diagrams
| Diagnostic pipeline | Deployment roadmap |
|---|---|
| ![](images/diagnostic-pipeline.png) | ![](images/deployment-roadmap.png) |

The roadmap plans discovery and prototype (months 1–2), a regional pilot in three districts (months 3–5), security hardening and government API integration (months 6–8), and rollout to all 64 districts (months 9–12).
