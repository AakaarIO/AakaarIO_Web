# tests/test_migrations.py
# Alembic owns the schema (app/core/migrate.py). These guard the two promises:
# migrations build exactly what the models describe, and a database made by
# create_all before migrations existed upgrades in place without losing rows.
#
# A model change without a migration fails test_migrations_match_the_models:
#   uv run alembic revision --autogenerate -m "what changed"

from uuid import uuid4

import pytest
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from sqlalchemy import create_engine, inspect, text
from sqlmodel import SQLModel

from app.core.migrate import import_models, migrate


@pytest.fixture
def engine(tmp_path):
    import_models()
    eng = create_engine(f"sqlite:///{tmp_path / 'm.db'}")
    yield eng
    eng.dispose()


def _diff(eng):
    with eng.connect() as conn:
        return compare_metadata(MigrationContext.configure(conn, opts={"compare_type": True}), SQLModel.metadata)


def test_migrations_match_the_models(engine):
    assert migrate(engine)
    assert _diff(engine) == []
    assert "alembic_version" in inspect(engine).get_table_names()


def test_migrating_twice_changes_nothing(engine):
    first = migrate(engine)
    assert migrate(engine) == first


def test_a_database_made_by_create_all_upgrades_in_place(engine):
    SQLModel.metadata.create_all(engine)
    uid = uuid4()
    with engine.begin() as conn:
        conn.execute(text("INSERT INTO user (uid, fullname, email, password, credits, is_2FA_enabled) "
                          "VALUES (:u, 'Asha', 'asha@example.com', 'x' , 250, 0)"), {"u": uid.hex})
    migrate(engine)
    with engine.connect() as conn:
        assert conn.execute(text("SELECT fullname FROM user WHERE email = 'asha@example.com'")).scalar() == "Asha"
    assert _diff(engine) == []
