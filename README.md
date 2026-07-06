# AgriConnect: Farmer Support Platform (Prototype)

AgriConnect is a prototype for a single digital system for agriculture in Bangladesh, where farmer records, input subsidies and extension advice are still mostly on paper and spread across offices. It registers farmers against their national ID, lets agriculture officers allocate inputs against crop targets, keeps an audit log of every allocation, sends SMS broadcasts, and has a crop disease diagnosis endpoint. I built the working Flask prototype and wrote the technical proposal around it.

Built in June–July 2026.

The source code and project documents are not public because this work was done for someone else. This repo only shows what the project does, my part in it and some images.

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
