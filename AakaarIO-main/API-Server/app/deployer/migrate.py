"""Additive, repeatable migration; no existing application tables are changed."""

from sqlalchemy import text
from sqlmodel import SQLModel
from . import models  # noqa: F401


def migrate(engine):
    tables = [
        t for name, t in SQLModel.metadata.tables.items() if name.startswith("deploy_")
    ]
    SQLModel.metadata.create_all(engine, tables=tables)
    with engine.begin() as connection:
        if engine.dialect.name == "sqlite":
            for operation in ("UPDATE", "DELETE"):
                connection.execute(
                    text(
                        f"CREATE TRIGGER IF NOT EXISTS deploy_audit_no_{operation.lower()} "
                        f"BEFORE {operation} ON deploy_audit BEGIN SELECT RAISE(ABORT, 'Deployment audit is append-only'); END"
                    )
                )
        elif engine.dialect.name == "postgresql":
            connection.execute(
                text(
                    "CREATE OR REPLACE FUNCTION deploy_reject_audit_mutation() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Deployment audit is append-only'; END; $$"
                )
            )
            connection.execute(
                text("DROP TRIGGER IF EXISTS deploy_audit_immutable ON deploy_audit")
            )
            connection.execute(
                text(
                    "CREATE TRIGGER deploy_audit_immutable BEFORE UPDATE OR DELETE ON deploy_audit FOR EACH ROW EXECUTE FUNCTION deploy_reject_audit_mutation()"
                )
            )


if __name__ == "__main__":
    from app.models import engine

    migrate(engine)
    print("Deployment schema v1 installed")
