"""Database schema setup through Alembic migrations.

On startup the app brings the database to the latest migration:
- empty database: run every migration;
- database created earlier by `create_all` (tables exist, no `alembic_version`):
  create any missing tables the old way, then mark it as being at the latest revision;
- database already under Alembic: apply migrations that have not run yet.
"""
from __future__ import annotations

from pathlib import Path

from alembic import command
from alembic.config import Config
from alembic.runtime.migration import MigrationContext
from sqlalchemy import inspect

from app.core.database import Base, engine

BACKEND_DIR = Path(__file__).resolve().parent.parent.parent


def alembic_config() -> Config:
    cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_DIR / "migrations"))
    return cfg


def prepare_database() -> None:
    cfg = alembic_config()
    tables = set(inspect(engine).get_table_names())
    if "alembic_version" in tables:
        command.upgrade(cfg, "head")
        return
    if tables - {"alembic_version"}:
        Base.metadata.create_all(engine)
        command.stamp(cfg, "head")
        return
    command.upgrade(cfg, "head")


def current_revision() -> str | None:
    with engine.connect() as conn:
        return MigrationContext.configure(conn).get_current_revision()
