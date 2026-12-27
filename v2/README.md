# AgriConnect (CAS) v2

Farmer registry, audited input vouchers, crop triage and SMS alerts, in Bangla and English. The earlier prototype is in `../v1/`. Scope and design: [DEVELOPMENT_PLAN.md](./DEVELOPMENT_PLAN.md).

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

## Test

```bash
# with the app running, in a second terminal
(cd backend && .venv/bin/python -m pytest -q)
(cd frontend && npm run build)
```

## Production

`docker compose up --build` with `POSTGRES_PASSWORD`, `AGRI_JWT_SECRET`, `AGRI_FIELD_ENCRYPTION_KEY`, `AGRI_SIGNING_SECRET` (32+ characters each), and for the first run `AGRI_ADMIN_EMAIL` / `AGRI_ADMIN_PASSWORD`. Demo accounts are off. Add officers and dealers from the Team page. Put HTTPS in front: camera, GPS and offline mode need it on phones. Set `AGRI_SMS_URL` and `AGRI_SMS_TOKEN` to send real SMS.

**Back up `AGRI_FIELD_ENCRYPTION_KEY`.** Without it NIDs and phone numbers cannot be read again.
