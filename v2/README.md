# AgriConnect (CAS) v2

Farmer registry, audited input vouchers, crop triage and SMS alerts, in Bangla and English. The earlier prototype is not included in this repository. Scope and design: [DEVELOPMENT_PLAN.md](./DEVELOPMENT_PLAN.md).

## Run

```bash
./setup.sh
```

Needs Python 3.11+, Node 20+ and internet. Every start installs fresh packages (a minute or two). Ctrl+C, or closing the terminal, stops the app and deletes the packages and download cache. Your database in `backend/data` is kept. Open http://127.0.0.1:5174 (API docs: http://127.0.0.1:8001/api/v1/docs).

Demo accounts are buttons on the sign-in page (password `AgriV2!2026`). To try the dealer counter use voucher `DEMQ2468`, PIN `2468`.

| Role | Email | Try this |
|---|---|---|
| HQ manager | hq@agriconnect.demo | Approve a voucher, check the audit log, see the map |
| Field officer | officer@agriconnect.demo | Turn off Wi-Fi, register a farmer, turn it on again |
| Dealer | dealer@agriconnect.demo | Redeem the demo voucher |
| Agronomist | agronomist@agriconnect.demo | Answer an uncertain crop case |
| Donor | donor@agriconnect.demo | Read-only totals, audit check, CSV |

## Development setup that keeps the packages

`setup.sh` is meant for trying the app: it deletes the installed packages when it stops. For development, install once and keep the packages:

```bash
cd backend
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/python -m uvicorn app.main:app --port 8001 --reload

cd ../frontend
npm ci
npm run dev
```

Environment variables are listed in [backend/.env.example](backend/.env.example). The backend reads them from the environment; it does not load a `.env` file by itself.

## Database migrations

The backend uses Alembic. On startup it upgrades the database to the latest migration. A database created by an older version (tables but no `alembic_version`) gets any missing tables and is marked as up to date.

```bash
cd backend
.venv/bin/alembic upgrade head                              # apply migrations
.venv/bin/alembic revision --autogenerate -m "describe it"   # after changing models
.venv/bin/alembic check                                     # fails if models and migrations differ
```

## Test and checks

```bash
cd backend
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt ruff
.venv/bin/python -m pytest -q
.venv/bin/ruff check .

cd ../frontend
npm ci
npm run lint
npm run format:check
npm run build
```

## Production

`docker compose up --build` with `POSTGRES_PASSWORD`, `AGRI_JWT_SECRET`, `AGRI_FIELD_ENCRYPTION_KEY`, `AGRI_SIGNING_SECRET` (32+ characters each), and for the first run `AGRI_ADMIN_EMAIL` / `AGRI_ADMIN_PASSWORD`. Demo accounts are off. Add officers and dealers from the Team page. Put HTTPS in front: camera, GPS and offline mode need it on phones. Set `AGRI_SMS_URL` and `AGRI_SMS_TOKEN` to send real SMS.

**Back up `AGRI_FIELD_ENCRYPTION_KEY`.** Without it NIDs and phone numbers cannot be read again.
