"""Shared test fixtures.

Integration tests need a real PostgreSQL (the schema uses JSONB, native enums
and `gen_random_uuid()`, none of which SQLite emulates). Point
`ORION_TEST_DATABASE_URL` at a disposable database; without it, integration
tests skip and the unit suite still runs.

Isolation model: the schema is migrated once per session, then each test runs
inside a transaction that is rolled back. `join_transaction_mode=
"create_savepoint"` lets application code call `session.commit()` normally —
it releases a savepoint rather than committing the outer transaction — so the
code under test is exercised exactly as it runs in production.

That model cannot work for a test whose work happens on *another* connection.
A Celery task — even under `task_always_eager` — builds its own session from
`shared.db.session.get_sessionmaker()`, so it cannot see rows that exist only
inside the test's open transaction: the Run it is handed looks absent and the
task returns immediately, leaving the Run QUEUED forever. Those tests are
marked `live_db`, which swaps the rollback connection for real commits. Rows
they leave behind are harmless because every test creates its own workspace
and every scoped query filters on it (global_rule 2).

Pooling is disabled process-wide for the same reason: a task runs under its
own event loop, and a pooled asyncpg connection cannot cross loops.
"""

from __future__ import annotations

import os

# Settings default to production (security review F14); tests say what they are.
os.environ.setdefault("ORION_ENVIRONMENT", "test")
# Pipeline tests run the Celery task body inline, as CI does
# (.github/workflows/backend-ci.yml); a developer's .env with eager off would
# otherwise leave those runs QUEUED forever.
os.environ.setdefault("ORION_CELERY_TASK_ALWAYS_EAGER", "true")
import uuid
from pathlib import Path
from collections.abc import AsyncIterator

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncEngine, AsyncSession, create_async_engine
from sqlalchemy.pool import NullPool

from alembic import command
from alembic.config import Config
from apps.crm_api.models.pipeline_stage import PipelineStage
from apps.crm_api.repositories.pipeline_stage import PipelineStageRepository
from shared.auth_rbac.permissions import sync_catalog
from shared.auth_rbac.repository import PermissionRepository, RoleRepository
from shared.auth_rbac.service import AuthService
from shared.auth_rbac.tokens import create_access_token
from shared.config.settings import get_settings
from shared.db.models.user import User
from shared.db.models.workspace import Workspace
from shared.db.session import disable_pooling, get_session

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def _test_database_url() -> str | None:
    """Explicit env var wins; otherwise fall back to .env via Settings."""
    from_env = os.environ.get("ORION_TEST_DATABASE_URL")
    if from_env:
        return from_env
    try:
        return get_settings().test_database_url
    except Exception:  # pragma: no cover - malformed .env should not break collection
        return None


requires_db = pytest.mark.skipif(
    _test_database_url() is None,
    reason="ORION_TEST_DATABASE_URL is not set; see tests/README.md",
)


@pytest.fixture(scope="session")
def database_url() -> str:
    url = _test_database_url()
    if url is None:
        pytest.skip("ORION_TEST_DATABASE_URL is not set")
    return url


@pytest.fixture(scope="session")
def migrated_database(database_url: str) -> str:
    """Apply every migration to the target database, from scratch.

    This is the automated form of the definition-of-done clause "migrations
    apply cleanly to a fresh database": it downgrades to base first, so a
    re-run against a dirty database still proves a clean forward path.
    """
    # Settings (and therefore alembic/env.py) must see the test URL.
    os.environ["ORION_DATABASE_URL"] = database_url
    get_settings.cache_clear()

    config = Config(os.path.join(REPO_ROOT, "alembic.ini"))
    config.set_main_option("script_location", os.path.join(REPO_ROOT, "alembic"))

    command.downgrade(config, "base")
    command.upgrade(config, "head")
    return database_url


@pytest.fixture(scope="session", autouse=True)
def _no_connection_pooling() -> None:
    """See the module docstring: tasks run under their own event loops."""
    disable_pooling()


@pytest.fixture
def live_db(request: pytest.FixtureRequest) -> bool:
    """Whether this test commits for real (marked `live_db`)."""
    return request.node.get_closest_marker("live_db") is not None


@pytest.fixture
async def db_engine(migrated_database: str) -> AsyncIterator[AsyncEngine]:
    engine = create_async_engine(migrated_database, poolclass=NullPool)
    try:
        yield engine
    finally:
        await engine.dispose()


@pytest.fixture
async def db_connection(db_engine: AsyncEngine, live_db: bool) -> AsyncIterator[AsyncConnection]:
    async with db_engine.connect() as connection:
        if live_db:
            # No enclosing transaction: the session below commits straight
            # through, so another connection can see the rows.
            yield connection
            return
        transaction = await connection.begin()
        try:
            yield connection
        finally:
            await transaction.rollback()


@pytest.fixture
async def session(
    db_engine: AsyncEngine, db_connection: AsyncConnection, live_db: bool
) -> AsyncIterator[AsyncSession]:
    async_session = (
        AsyncSession(bind=db_engine, expire_on_commit=False)
        if live_db
        else AsyncSession(
            bind=db_connection,
            expire_on_commit=False,
            join_transaction_mode="create_savepoint",
        )
    )
    try:
        yield async_session
    finally:
        await async_session.close()


# ── domain fixtures ───────────────────────────────────────────────────────


@pytest.fixture
async def workspace(session: AsyncSession) -> Workspace:
    ws = Workspace(name="Acme Corp", slug=f"acme-{uuid.uuid4().hex[:8]}")
    session.add(ws)
    await session.flush()
    return ws


@pytest.fixture
async def other_workspace(session: AsyncSession) -> Workspace:
    """A second tenant, used to prove cross-workspace isolation."""
    ws = Workspace(name="Globex", slug=f"globex-{uuid.uuid4().hex[:8]}")
    session.add(ws)
    await session.flush()
    return ws


@pytest.fixture
def user_password() -> str:
    return "correct-horse-battery"


@pytest.fixture
async def user(session: AsyncSession, workspace: Workspace, user_password: str) -> User:
    service = AuthService(session, workspace.id)
    return await service.register_user(
        email="ada@acme.example.com",
        full_name="Ada Lovelace",
        password=user_password,
    )


@pytest.fixture
async def user_with_runs_read(session: AsyncSession, workspace: Workspace, user: User) -> User:
    """`user`, granted the `runs:read` permission via an 'analyst' role."""
    permissions = PermissionRepository(session)
    roles = RoleRepository(session, workspace.id)

    permission = await permissions.ensure(resource="runs", action="read")
    role = await roles.create(name="analyst", description="Can read runs")
    await roles.grant_permission(role_id=role.id, permission_id=permission.id)
    await roles.assign_to_user(user_id=user.id, role_id=role.id)
    return user


def _token_for(user: User) -> str:
    return create_access_token(user_id=user.id, workspace_id=user.workspace_id)


@pytest.fixture
def token(user: User) -> str:
    return _token_for(user)


@pytest.fixture
def privileged_token(user_with_runs_read: User) -> str:
    return _token_for(user_with_runs_read)


@pytest.fixture
async def unprivileged_user(
    session: AsyncSession, workspace: Workspace, user_password: str
) -> User:
    """A second member of the workspace, granted nothing.

    Every fixture that grants permissions (`user_with_runs_read`, `crm_user`,
    `belt_user`) grants them to `user` itself, so a test that needs both a
    granted and an ungranted caller needs two different people — asking for
    `token` and `privileged_token` in one test yields two tokens for the
    same, now-privileged user.
    """
    return await AuthService(session, workspace.id).register_user(
        email="nobody@acme.example.com",
        full_name="No Body",
        password=user_password,
    )


@pytest.fixture
def unprivileged_token(unprivileged_user: User) -> str:
    return _token_for(unprivileged_user)


@pytest.fixture
async def crm_user(session: AsyncSession, workspace: Workspace, user: User) -> User:
    """`user`, granted every CRM read/write permission via a single role.

    CRUD/business-logic tests use this as the "can do anything" caller so
    they are not each responsible for wiring up permissions by hand; RBAC
    enforcement itself is proven once (see test_leads_and_conversion.py's
    under-privileged test), not repeated per entity.
    """
    codes = await sync_catalog(session)
    permission_repo = PermissionRepository(session)
    roles = RoleRepository(session, workspace.id)

    crm_resources = (
        "leads",
        "contacts",
        "companies",
        "deals",
        "tasks",
        "pipeline_stages",
    )
    user.level = 5  # approves their own work
    role = await roles.create(name="crm-user", description="Full CRM access")
    for code in codes:
        resource, _, action = code.partition(":")
        if resource not in crm_resources:
            continue
        permission = await permission_repo.get_by_code(resource=resource, action=action)
        assert permission is not None
        await roles.grant_permission(role_id=role.id, permission_id=permission.id)
    await roles.assign_to_user(user_id=user.id, role_id=role.id)
    return user


@pytest.fixture
def crm_token(crm_user: User) -> str:
    return _token_for(crm_user)


# ── CRM domain fixtures ──────────────────────────────────────────────────


@pytest.fixture
async def pipeline_stages(session: AsyncSession, workspace: Workspace) -> dict[str, PipelineStage]:
    """A minimal, realistic pipeline: one open stage plus the two terminal
    ones every DealService.transition_stage test needs."""
    repo = PipelineStageRepository(session, workspace.id)
    prospecting = await repo.create(name="Prospecting", order=0)
    won = await repo.create(name="Won", order=1, is_won=True)
    lost = await repo.create(name="Lost", order=2, is_lost=True)
    return {"open": prospecting, "won": won, "lost": lost}


# ── HTTP clients ──────────────────────────────────────────────────────────


def _client_for(app_module: str, session: AsyncSession) -> AsyncClient:
    """Build a client whose app shares the test's transaction-bound session."""
    from importlib import import_module

    app = import_module(app_module).app

    async def _override() -> AsyncIterator[AsyncSession]:
        yield session

    app.dependency_overrides[get_session] = _override
    return AsyncClient(transport=ASGITransport(app=app), base_url="http://test")


@pytest.fixture
async def crm_client(session: AsyncSession) -> AsyncIterator[AsyncClient]:
    from apps.crm_api.main import app

    client = _client_for("apps.crm_api.main", session)
    try:
        yield client
    finally:
        await client.aclose()
        app.dependency_overrides.clear()


@pytest.fixture
async def belt_client(session: AsyncSession) -> AsyncIterator[AsyncClient]:
    from apps.databelt_api.main import app

    client = _client_for("apps.databelt_api.main", session)
    try:
        yield client
    finally:
        await client.aclose()
        app.dependency_overrides.clear()


@pytest.fixture
def csv_upload(tmp_path_factory: pytest.TempPathFactory, monkeypatch: pytest.MonkeyPatch):
    """Put a CSV where a workspace's uploads live and return its name — a CSV
    source reads only those (security review F3), never an arbitrary path."""
    import shutil

    from shared.config.settings import get_settings

    root = tmp_path_factory.mktemp("csv-imports")
    monkeypatch.setenv("ORION_CSV_IMPORTS_ROOT", str(root))
    get_settings.cache_clear()

    def place(workspace_id: uuid.UUID, path: Path) -> str:
        target = root / str(workspace_id)
        target.mkdir(parents=True, exist_ok=True)
        shutil.copy(path, target / path.name)
        return path.name

    yield place
    get_settings.cache_clear()
