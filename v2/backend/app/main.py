from app.core.web import create_app
from app.routers import crop_cases, farmers, ops, vouchers
from app.seed import seed

app = create_app("Farmer registry, audited input vouchers, crop triage and SMS alerts for agribusiness, NGOs and donors.",
                 [farmers.router, vouchers.router, crop_cases.router, ops.router], seed)
