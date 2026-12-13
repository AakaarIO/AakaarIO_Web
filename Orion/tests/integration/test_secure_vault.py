"""The Secure Vault on PostgreSQL: who gets in, the second check, what is kept."""

from __future__ import annotations

# ruff: noqa: F811 — fixtures imported from other test modules
import uuid
from datetime import UTC, datetime, timedelta

import pytest
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from httpx import AsyncClient, Response
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.vault import VaultBlob, VaultFile
from apps.crm_api.services import vault
from shared.auth_rbac.aakaario_sso import SSO_ONLY_PASSWORD
from shared.auth_rbac.tokens import create_access_token
from shared.db.models.user import User
from shared.db.models.workspace import Workspace
from shared.security.vault import VaultError, open_file, seal_file
from tests.integration.test_aakaario_integration import _handoff, sso_keys  # noqa: F401
from tests.integration.test_access_levels import Company, _person, co  # noqa: F401

pytestmark = pytest.mark.integration
V = "/api/v1/vault"
SECRET = b"Salary sheet: do not share\n" * 50


class Door:
    """A caller with their unlocked ticket."""

    def __init__(self, c: AsyncClient, headers: dict[str, str]) -> None:
        self.c, self.h = c, headers

    async def __call__(self, method: str, path: str, **kw: object) -> Response:
        return await self.c.request(method, V + path, headers=self.h, **kw)  # type: ignore[arg-type]


async def _open(c: AsyncClient, co: Company, who: str) -> Door:
    r = await c.post(f"{V}/unlock", headers=co.h(who), json={"password": "correct-horse-1"})
    assert r.status_code == 200, r.text
    return Door(c, {**co.h(who), "X-Vault-Ticket": r.json()["ticket"]})


async def _folder(door: Door, name: str = "HR", **over: object) -> str:
    r = await door("POST", "/folders", json={"name": name, **over})
    assert r.status_code == 201, r.text
    return r.json()["id"]


async def _put(
    door: Door, folder: str, name: str = "salaries.xlsx", data: bytes = SECRET
) -> Response:
    return await door("POST", f"/folders/{folder}/files", params={"name": name}, content=data)


# ── who gets in ───────────────────────────────────────────────────────────
async def test_the_vault_does_not_exist_for_those_outside(
    crm_client: AsyncClient, co: Company
) -> None:
    owner = await _open(crm_client, co, "owner")
    folder = await _folder(owner)
    file = (await _put(owner, folder)).json()["id"]
    unknown = (await crm_client.get("/api/v1/nothing-here", headers=co.h("emp"))).json()
    for who in ("emp", "lead", "manager"):
        me = (await crm_client.get("/api/v1/auth/me", headers=co.h(who))).json()
        assert me["vault"] is False
        for method, path in [
            ("GET", "/status"), ("POST", "/unlock"), ("GET", "/folders"), ("GET", "/bin"),
            ("GET", f"/folders/{folder}/files"), ("GET", f"/files/{file}/content"),
        ]:  # fmt: skip
            r = await crm_client.request(method, V + path, headers=co.h(who), json={})
            assert r.status_code == 404 and r.json() == unknown, (who, path)
    log = (await owner("GET", "/activity?limit=100")).json()["items"]
    assert sum(x["action"] == "refused" for x in log) == 18


async def test_being_allowed_is_not_enough_without_the_second_check(
    crm_client: AsyncClient, session: AsyncSession, co: Company
) -> None:
    r = await crm_client.get(f"{V}/folders", headers=co.h("owner"))
    assert r.status_code == 423
    wrong = await crm_client.post(f"{V}/unlock", headers=co.h("owner"), json={"password": "nope"})
    assert wrong.status_code == 422

    owner = await _open(crm_client, co, "owner")
    assert (await owner("GET", "/folders")).status_code == 200
    # someone else's ticket, or an ordinary sign-in token, opens nothing
    for ticket in (
        owner.h["X-Vault-Ticket"],
        create_access_token(user_id=uuid.UUID(co.ids["admin"]), workspace_id=co.workspace_id),
    ):
        h = {**co.h("admin"), "X-Vault-Ticket": ticket}
        assert (await crm_client.get(f"{V}/folders", headers=h)).status_code == 423
    # and a ticket is not a sign-in
    h = {"Authorization": f"Bearer {owner.h['X-Vault-Ticket']}"}
    assert (await crm_client.get("/api/v1/auth/me", headers=h)).status_code == 401

    # signing out everywhere closes the vault too, even with a new sign-in
    user = await session.get(User, uuid.UUID(co.ids["owner"]))
    assert user is not None
    user.token_version += 1
    await session.flush()
    fresh = create_access_token(user_id=user.id, workspace_id=co.workspace_id, token_version=1)
    h = {"Authorization": f"Bearer {fresh}", "X-Vault-Ticket": owner.h["X-Vault-Ticket"]}
    assert (await crm_client.get(f"{V}/folders", headers=h)).status_code == 423


async def test_aakaario_accounts_confirm_with_2fa(
    crm_client: AsyncClient,
    session: AsyncSession,
    co: Company,
    sso_keys: Ed25519PrivateKey,
) -> None:
    uid = str(uuid.uuid4())
    await session.execute(
        update(User)
        .where(User.id == uuid.UUID(co.ids["owner"]))
        .values(external_ref=f"aakaario:user:{uid}", hashed_password=SSO_ONLY_PASSWORD)
    )
    session.expire_all()

    async def unlock(**body: object) -> Response:
        return await crm_client.post(f"{V}/unlock", headers=co.h("owner"), json=body)

    def proof(**over: object) -> str:
        return _handoff(
            sso_keys, uid=over.pop("uid", uid), email="o@x.io", **{"aud": "orion-step-up", **over}
        )  # type: ignore[arg-type]

    assert (await crm_client.get(f"{V}/status", headers=co.h("owner"))).json()[
        "method"
    ] == "aakaario"
    assert (await unlock(password=SSO_ONLY_PASSWORD)).status_code == 422  # not a password
    assert (await unlock(token=proof(aud="orion"))).status_code == 422  # a sign-in token
    assert (await unlock(token=proof(uid=str(uuid.uuid4())))).status_code == 422  # someone else's
    old = datetime.now(UTC) - timedelta(minutes=5)
    assert (await unlock(token=proof(iat=old, exp=old + timedelta(seconds=60)))).status_code == 422
    forged = _handoff(Ed25519PrivateKey.generate(), uid=uid, email="o@x.io", aud="orion-step-up")
    assert (await unlock(token=forged)).status_code == 422
    good = proof()
    assert (await unlock(token=good)).status_code == 200
    assert (await unlock(token=good)).status_code == 422  # works once
    # nor does the proof sign anyone in
    r = await crm_client.post("/api/v1/auth/sso/aakaario", json={"token": proof()})
    assert r.status_code == 401


# ── folders and sharing ───────────────────────────────────────────────────
async def test_owner_only_folders_stay_secret_from_admins(
    crm_client: AsyncClient, co: Company
) -> None:
    owner, admin = await _open(crm_client, co, "owner"), await _open(crm_client, co, "admin")
    secret = await _folder(owner, "Company sale", owner_only=True)
    file = (await _put(owner, secret, "offer from Globex.pdf")).json()["id"]
    assert (
        await admin("POST", "/folders", json={"name": "x", "owner_only": True})
    ).status_code == 403
    assert (await admin("GET", "/folders")).json()["folders"] == []
    for method, path in [
        ("GET", f"/folders/{secret}/files"), ("GET", f"/files/{file}/content"),
        ("DELETE", f"/files/{file}"), ("DELETE", f"/folders/{secret}"),
    ]:  # fmt: skip
        assert (await admin(method, path)).status_code == 404
    # a name clash doesn't say why, and no log an Admin can read names it
    clash = await admin("POST", "/folders", json={"name": "Company sale"})
    assert clash.status_code == 409 and "exist" not in clash.text
    seen = (await admin("GET", "/activity?limit=100")).text
    seen += (await crm_client.get("/api/v1/access/audit?limit=100", headers=co.h("admin"))).text
    assert "Company sale" not in seen and "Globex" not in seen
    assert "offer from Globex.pdf" in (await owner("GET", "/activity?limit=100")).text
    me = co.ids["manager"]
    r = await owner("PUT", f"/folders/{secret}/access", json={"managers": [{"user_id": me}]})
    assert r.status_code == 422


async def test_a_manager_opens_only_what_was_shared(crm_client: AsyncClient, co: Company) -> None:
    admin = await _open(crm_client, co, "admin")
    shared, private = await _folder(admin, "Contracts"), await _folder(admin, "Payroll")
    file = (await _put(admin, shared, "lease.pdf")).json()["id"]
    hidden = (await _put(admin, private)).json()["id"]
    url = f"/folders/{shared}/access"
    for who in ("emp", "lead", "admin2"):  # only Managers can be given a folder
        r = await admin("PUT", url, json={"managers": [{"user_id": co.ids[who]}]})
        assert r.status_code == 422
    grant = {"user_id": co.ids["manager"]}
    assert (await admin("PUT", url, json={"managers": [grant]})).status_code == 200

    manager = await _open(crm_client, co, "manager")
    got = (await manager("GET", "/folders")).json()
    assert [f["name"] for f in got["folders"]] == ["Contracts"]
    assert "managers" not in got and "managers" not in got["folders"][0]
    assert (await manager("GET", f"/files/{file}/content")).content == SECRET
    assert (await manager("GET", f"/files/{hidden}/content")).status_code == 404
    assert (await _put(manager, shared)).status_code == 403  # read only
    assert (await manager("DELETE", f"/files/{file}")).status_code == 403
    for path in ("/bin", "/activity"):
        assert (await manager("GET", path)).status_code == 403

    await admin("PUT", url, json={"managers": [{**grant, "can_upload": True}]})
    mine = (await _put(manager, shared, "notes.txt")).json()
    assert mine["can_delete"] is True
    assert (await manager("DELETE", f"/files/{mine['id']}")).status_code == 204

    # taking it back, or losing the level, works on the ticket they already hold
    r = await crm_client.patch(
        f"/api/v1/access/people/{co.ids['manager']}", headers=co.h("owner"), json={"level": 2}
    )
    assert r.status_code == 200
    assert (await manager("GET", f"/files/{file}/content")).status_code == 404
    assert (await admin("GET", "/folders")).json()["folders"][0]["managers"] == []


async def test_another_company_cannot_reach_in(
    crm_client: AsyncClient, session: AsyncSession, co: Company, other_workspace: Workspace
) -> None:
    owner = await _open(crm_client, co, "owner")
    folder = await _folder(owner)
    file = (await _put(owner, folder)).json()["id"]
    spy = await _person(session, other_workspace, "spy", 5)
    other = Company({"spy": str(spy.id)}, other_workspace.id, other_workspace.slug)
    door = await _open(crm_client, other, "spy")
    for method, path in [
        ("GET", f"/files/{file}/content"), ("GET", f"/folders/{folder}/files"),
        ("DELETE", f"/files/{file}"), ("POST", f"/files/{file}/restore"),
    ]:  # fmt: skip
        assert (await door(method, path)).status_code == 404
    assert (await _put(door, folder)).status_code == 404


# ── files ─────────────────────────────────────────────────────────────────
async def test_files_are_encrypted_and_tied_to_their_row(
    crm_client: AsyncClient, session: AsyncSession, co: Company
) -> None:
    owner = await _open(crm_client, co, "owner")
    folder = await _folder(owner)
    a, b = (
        (await _put(owner, folder, "a.txt")).json(),
        (await _put(owner, folder, "b.txt", b"other")).json(),
    )
    blobs = {
        str(x.file_id): x.ciphertext for x in (await session.execute(select(VaultBlob))).scalars()
    }
    assert SECRET[:20] not in blobs[a["id"]]
    r = await owner("GET", f"/files/{a['id']}/content")
    assert r.content == SECRET and r.headers["content-type"] == "application/octet-stream"
    assert r.headers["content-disposition"].startswith("attachment")
    assert (
        r.headers["cache-control"] == "no-store"
        and r.headers["x-content-type-options"] == "nosniff"
    )

    # someone with the database swaps one file's bytes and key into another's row
    src = await session.get(VaultFile, uuid.UUID(a["id"]))
    dst = await session.get(VaultFile, uuid.UUID(b["id"]))
    assert src is not None and dst is not None
    dst.wrapped_key = src.wrapped_key
    await session.execute(
        update(VaultBlob).where(VaultBlob.file_id == dst.id).values(ciphertext=blobs[a["id"]])
    )
    await session.flush()
    assert (await owner("GET", f"/files/{b['id']}/content")).status_code == 500


def test_sealing_detects_any_change() -> None:
    key, sealed = seal_file(b"hello", context="w:1")
    assert open_file(key, sealed, context="w:1") == b"hello"
    assert seal_file(b"hello", context="w:1")[1] != sealed  # a new key every time
    for k, s, c in [
        (key, sealed, "w:2"), (key, sealed[:-1] + bytes([sealed[-1] ^ 1]), "w:1"), (key[:-1], sealed, "w:1"),
    ]:  # fmt: skip
        with pytest.raises(VaultError):
            open_file(k, s, context=c)


async def test_names_and_sizes(
    crm_client: AsyncClient, co: Company, monkeypatch: pytest.MonkeyPatch
) -> None:
    owner = await _open(crm_client, co, "owner")
    folder = await _folder(owner)
    assert (await _put(owner, folder, "..\\..\\etc/passwd")).json()["name"] == "passwd"
    assert (await _put(owner, folder, "वेतन \r\nX-Bad: 1.pdf")).json()["name"] == "वेतन X-Bad 1.pdf"
    assert (await _put(owner, folder, "../..")).status_code == 422
    assert (await _put(owner, folder, data=b"")).status_code == 422
    assert len(vault.clean_name("a" * 300 + ".pdf")) == 200
    monkeypatch.setattr(vault, "MAX_FILE", 10)
    assert (await _put(owner, folder)).status_code == 413
    monkeypatch.setattr(vault, "MAX_FILE", 10_000_000)
    monkeypatch.setattr(vault, "QUOTA", len(SECRET) * 2 + 100)
    assert (await _put(owner, folder)).status_code == 413


async def test_deleted_files_wait_thirty_days(
    crm_client: AsyncClient, session: AsyncSession, co: Company
) -> None:
    owner = await _open(crm_client, co, "owner")
    folder = await _folder(owner)
    file = (await _put(owner, folder)).json()["id"]
    assert (await owner("DELETE", f"/files/{file}")).status_code == 204
    assert (await owner("GET", f"/files/{file}/content")).status_code == 404
    assert (await owner("GET", f"/folders/{folder}/files")).json() == []
    assert (await owner("DELETE", f"/folders/{folder}")).status_code == 409  # still in the bin
    assert [f["id"] for f in (await owner("GET", "/bin")).json()] == [file]
    assert (await owner("POST", f"/files/{file}/restore")).status_code == 200
    assert (await owner("GET", f"/files/{file}/content")).content == SECRET

    await owner("DELETE", f"/files/{file}")
    for days, left in ((29, 1), (31, 0)):
        await session.execute(
            update(VaultFile).values(deleted_at=datetime.now(UTC) - timedelta(days=days))
        )
        await vault.purge(session)
        assert len((await session.execute(select(VaultBlob.file_id))).all()) == left
    assert (await owner("DELETE", f"/folders/{folder}")).status_code == 204
    actions = {x["action"] for x in (await owner("GET", "/activity?limit=100")).json()["items"]}
    assert {
        "unlocked",
        "uploaded",
        "downloaded",
        "deleted",
        "restored",
        "folder_deleted",
    } <= actions
