"""Agreements: an uploaded Word document, signed once each by the people asked,
within 24 hours, with nothing else in the document able to change."""

from __future__ import annotations

# ruff: noqa: F811 — fixtures imported from other test modules
import base64
import hashlib
import io
import struct
import uuid
import zipfile
import zlib
from datetime import UTC, datetime, timedelta

import pytest
from httpx import AsyncClient
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.agreement import Agreement, AgreementBlob, AgreementSigner
from apps.crm_api.models.people_ops import Notification
from shared.db.models.audit import AuditLog
from tests.integration.test_access_levels import Company, co  # noqa: F401
from tests.integration.test_nova import FakeModel, model, say  # noqa: F401

pytestmark = [pytest.mark.integration, pytest.mark.live_db]

A = "/api/v1/agreements"
TYPES = (
    '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
    '<Default Extension="xml" ContentType="application/xml"/>'
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'
)
BODY = (
    '<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
    "<w:body><w:p><w:r><w:t>Both parties agree to the terms.</w:t></w:r></w:p>"
    "<w:p><w:r><w:t>Signed by: </w:t></w:r><w:r><w:t>EMP</w:t></w:r></w:p><w:p><w:r><w:t>Team lead: Lead</w:t></w:r></w:p>"
    "<w:p><w:r><w:t>Operations: Mannager</w:t></w:r></w:p>"
    '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr></w:body></w:document>'
)
RELS = '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>'


def word(extra: dict[str, bytes] | None = None, **replace: str) -> bytes:
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", replace.get("types", TYPES))
        z.writestr("word/document.xml", replace.get("body", BODY))
        z.writestr("word/_rels/document.xml.rels", RELS)
        z.writestr("word/styles.xml", "<styles/>")
        for name, raw in (extra or {}).items():
            z.writestr(name, raw)
    return out.getvalue()


def png(width: int = 300, height: int = 90) -> str:
    def chunk(kind: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))

    rows = b"".join(b"\x00" + b"\xff" * width for _ in range(height))
    raw = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 0, 0, 0, 0))
    raw += chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b"")
    return "data:image/png;base64," + base64.b64encode(raw).decode()


async def send(c: AsyncClient, co: Company, data: bytes, who: str = "owner", **params: str):
    q = {"title": "Services agreement", "file_name": "Services agreement.docx", **params}
    return await c.post(A, headers={**co.h(who), "Content-Type": "application/octet-stream"}, params=q, content=data)


async def test_only_a_plain_word_document_from_an_admin_is_taken(crm_client: AsyncClient, co: Company) -> None:
    c = crm_client
    assert (await send(c, co, word(), who="manager")).status_code == 403
    assert (await send(c, co, b"%PDF-1.7 not a word file")).status_code == 422
    assert (await send(c, co, word(), file_name="agreement.pdf")).status_code == 422
    r = await send(c, co, word({"word/vbaProject.bin": b"x"}))
    assert r.status_code == 422 and "macros" in r.text
    r = await send(c, co, word(), audience="people", people=str(uuid.uuid4()))
    assert r.status_code == 422 and "Nobody would be asked" in r.text
    assert (await send(c, co, word(), audience="team")).status_code == 422
    assert (await c.get(A, headers=co.h("emp"))).json() == {"can_upload": False, "items": []}


async def test_people_sign_once_within_the_day_and_nothing_else_can_change(
    crm_client: AsyncClient, session: AsyncSession, co: Company
) -> None:
    c, original = crm_client, word()
    r = await send(c, co, original, audience="people", people=f"{co.ids['emp']},{co.ids['lead']},{co.ids['manager']}")
    assert r.status_code == 201, r.text
    made = r.json()
    ident, base = made["id"], f"{A}/{made['id']}"
    assert made["total"] == 3 and made["signed"] == 0 and made["state"] == "open" and made["audience"] == "3 people"
    assert made["sha256"] == hashlib.sha256(original).hexdigest()
    closes = datetime.fromisoformat(made["closes_at"])
    assert timedelta(hours=23, minutes=59) < closes - datetime.now(UTC) <= timedelta(hours=24)

    # The three are told at once, with a link straight to it. Nobody else is.
    await session.commit()
    told = (await session.execute(select(Notification).where(Notification.event == "agreement.sign", Notification.entity_id == uuid.UUID(ident)))).scalars().all()
    assert {str(n.user_id) for n in told} == {co.ids["emp"], co.ids["lead"], co.ids["manager"]}
    assert told[0].title == "Please sign: Services agreement" and told[0].link == f"/agreements?open={ident}"
    # And by email, each of them, straight away: it was tried the moment the upload finished
    # (this test server has no mail service, which is what the attempt reports).
    assert {n.category for n in told} == {"team"} and "open for 24 hours" in told[0].body
    assert ["Document", "Services agreement.docx"] in told[0].facts and any(k == "Sign by" for k, _ in told[0].facts)
    assert all(n.email_status == "pending" and n.attempts == 1 and "Email isn't set up" in (n.last_error or "") for n in told)

    # Who sees it: those asked, and Admins and Owners. To the rest it doesn't exist.
    assert [x["id"] for x in (await c.get(A, headers=co.h("emp"))).json()["items"]] == [ident]
    assert (await c.get(A, headers=co.h("manager2"))).json()["items"] == []
    assert (await c.get(base, headers=co.h("manager2"))).status_code == 404
    assert (await c.get(f"{base}/file", headers=co.h("manager2"))).status_code == 404
    assert (await c.get(base, headers=co.h("admin"))).json()["asked_me"] is False
    # The document comes back exactly as it went in.
    assert (await c.get(f"{base}/file", headers=co.h("emp"))).content == original

    # Signing: only if asked, only having agreed, only something that is a signature.
    typed = {"kind": "typed", "name": "Emp", "agreed": True}
    r = await c.post(f"{base}/sign", headers=co.h("admin"), json=typed)
    assert r.status_code == 403 and "weren't asked" in r.text
    assert (await c.post(f"{base}/sign", headers=co.h("manager2"), json=typed)).status_code == 404
    assert (await c.post(f"{base}/sign", headers=co.h("emp"), json={**typed, "agreed": False})).status_code == 422
    assert (await c.post(f"{base}/sign", headers=co.h("emp"), json={**typed, "name": "1"})).status_code == 422
    bad = "data:image/png;base64," + base64.b64encode(b"<svg onload=alert(1)>" * 4).decode()
    assert (await c.post(f"{base}/sign", headers=co.h("emp"), json={"kind": "drawn", "image": bad, "agreed": True})).status_code == 422
    assert (await c.post(f"{base}/signed-copy".replace("/signed-copy", "/sign"), headers=co.h("emp"), json={"kind": "other", "agreed": True})).status_code == 422
    assert (await c.get(f"{base}/signed-copy", headers=co.h("owner"))).status_code == 409  # nobody yet

    r = await c.post(f"{base}/sign", headers=co.h("emp"), json=typed)
    assert r.status_code == 200 and r.json()["signed"] == 1 and r.json()["total"] == 3, r.text
    # It shows at once, to everyone who can see the agreement.
    seen = (await c.get(base, headers=co.h("lead"))).json()
    assert seen["signed"] == 1 and seen["my_signed_at"] is None
    first = seen["signers"][0]
    assert first["user_id"] == co.ids["emp"] and first["typed_name"] == "Emp" and first["signed_at"]
    # Once: it can't be signed again or changed.
    r = await c.post(f"{base}/sign", headers=co.h("emp"), json={**typed, "name": "Someone Else"})
    assert r.status_code == 409 and "already signed" in r.text

    r = await c.post(f"{base}/sign", headers=co.h("lead"), json={"kind": "drawn", "image": png(), "agreed": True})
    assert r.status_code == 200 and r.json()["signed"] == 2, r.text
    images = (await c.get(f"{base}/signatures", headers=co.h("owner"))).json()
    assert list(images) == [co.ids["lead"]] and images[co.ids["lead"]] == png()

    # There is no way to change the document or anyone's signature.
    for method in ("PUT", "PATCH", "POST", "DELETE"):
        assert (await c.request(method, f"{base}/file", headers=co.h("owner"), content=b"x")).status_code == 405
        assert (await c.request(method, f"{base}/signatures", headers=co.h("owner"), content=b"x")).status_code == 405
    assert (await c.put(base, headers=co.h("owner"), json={"title": "x"})).status_code == 405
    # Editing what is around it, and removing it, are for Admins and Owners only.
    assert (await c.patch(base, headers=co.h("emp"), json={"title": "Mine now"})).status_code == 403
    assert (await c.delete(base, headers=co.h("emp"))).status_code == 403

    # After 24 hours signing is closed, whoever asks.
    await session.execute(update(Agreement).where(Agreement.id == uuid.UUID(ident)).values(closes_at=datetime.now(UTC) - timedelta(seconds=1)))
    await session.commit()
    r = await c.post(f"{base}/sign", headers=co.h("manager"), json={"kind": "typed", "name": "Man Ager", "agreed": True})
    assert r.status_code == 409 and "closed" in r.text
    last = (await c.get(base, headers=co.h("owner"))).json()
    assert last["state"] == "closed" and last["signed"] == 2 and last["total"] == 3

    # The signed copy: the original with a page of signatures after it. Every other part is untouched.
    r = await c.get(f"{base}/signed-copy", headers=co.h("emp"))
    assert r.status_code == 200 and "signed" in r.headers["content-disposition"]
    with zipfile.ZipFile(io.BytesIO(r.content)) as z, zipfile.ZipFile(io.BytesIO(original)) as o:
        assert z.testzip() is None
        body = z.read("word/document.xml").decode()
        assert "<w:p><w:r><w:t>Both parties agree to the terms.</w:t></w:r></w:p>" in body  # its own text is as it was
        assert "Both parties agree to the terms." in body and body.index("Signatures") > body.index("Both parties")
        assert "Emp" in body and "Not signed: " in body and made["sha256"] in body
        # Beside their name, where the document writes it: typed in that line, drawn as a picture in the other.
        line = body[body.index("<w:t>EMP</w:t>") : body.index("Team lead: Lead")]
        assert "<w:i/>" in line and "   Emp</w:t>" in line
        after = body[body.index("Team lead: Lead") : body.index("Operations: Mannager")]
        assert "rIdOrionBeside2" in after and "<w:drawing>" in after
        assert z.read("word/media/orion_beside_2.png").startswith(b"\x89PNG")
        assert body.rstrip().endswith("</w:sectPr></w:body></w:document>")
        assert z.read("word/styles.xml") == o.read("word/styles.xml")
        assert z.read("word/media/orion_signature_2.png").startswith(b"\x89PNG")
        assert 'Extension="png"' in z.read("[Content_Types].xml").decode()
        assert "rIdOrionSig2" in z.read("word/_rels/document.xml.rels").decode()
    # The stored original is still exactly what was uploaded.
    assert (await c.get(f"{base}/file", headers=co.h("owner"))).content == original

    acts = (await session.execute(
        select(AuditLog.action).where(AuditLog.workspace_id == co.workspace_id, AuditLog.entity_type == "agreement").order_by(AuditLog.created_at)
    )).scalars().all()  # fmt: skip
    assert acts == ["agreement.uploaded", "agreement.signed", "agreement.signed"]
    who = (await session.execute(select(AgreementSigner).where(AgreementSigner.user_id == uuid.UUID(co.ids["emp"])))).scalar_one()
    assert who.ip and who.kind == "typed" and who.image is None


async def test_everyone_signing_completes_it_and_a_tampered_file_is_refused(
    crm_client: AsyncClient, session: AsyncSession, co: Company
) -> None:
    c = crm_client
    r = await send(c, co, word(), who="admin", audience="people", people=co.ids["emp"])
    ident, base = r.json()["id"], f"{A}/{r.json()['id']}"
    # Unsigned, it can be closed early or removed by an Admin.
    other = (await send(c, co, word(), who="admin")).json()
    assert other["audience"] == "Everyone" and other["total"] >= 7
    assert (await c.post(f"{A}/{other['id']}/close", headers=co.h("emp"))).status_code == 403
    assert (await c.post(f"{A}/{other['id']}/close", headers=co.h("admin"))).status_code == 200
    r = await c.post(f"{A}/{other['id']}/sign", headers=co.h("emp"), json={"kind": "typed", "name": "Emp", "agreed": True})
    assert r.status_code == 409
    assert (await c.delete(f"{A}/{other['id']}", headers=co.h("admin"))).status_code == 204
    assert (await c.get(f"{A}/{other['id']}", headers=co.h("admin"))).status_code == 404

    r = await c.post(f"{base}/sign", headers=co.h("emp"), json={"kind": "typed", "name": "Emp", "agreed": True})
    assert r.json() == {"signed": 1, "total": 1, "signed_at": r.json()["signed_at"]}
    assert (await c.get(base, headers=co.h("admin"))).json()["state"] == "complete"
    await session.commit()
    done = (await session.execute(select(Notification).where(Notification.event == "agreement.complete"))).scalars().all()
    assert [str(n.user_id) for n in done] == [co.ids["admin"]] and done[0].title == "Everyone has signed: Services agreement"

    # If the stored document were ever altered, it is refused, not served as the signed one.
    blob = (await session.execute(select(AgreementBlob).where(AgreementBlob.agreement_id == uuid.UUID(ident)))).scalar_one()
    blob.ciphertext = blob.ciphertext[:-1] + bytes([blob.ciphertext[-1] ^ 1])
    await session.commit()
    assert (await c.get(f"{base}/file", headers=co.h("admin"))).status_code == 500
    assert (await c.get(f"{base}/signed-copy", headers=co.h("admin"))).status_code == 500


async def test_only_someone_the_document_names_can_sign_and_only_as_themselves(
    crm_client: AsyncClient, session: AsyncSession, co: Company, model: FakeModel
) -> None:
    c = crm_client
    r = await send(c, co, word(), audience="people", people=",".join(co.ids[w] for w in ("emp", "lead", "manager", "admin2")))
    assert r.status_code == 201 and r.json()["named"] == 2, r.text  # Emp and Lead are written in it
    base = f"{A}/{r.json()['id']}"
    seen = {s["name"]: s for s in (await c.get(base, headers=co.h("owner"))).json()["signers"]}
    assert seen["Emp"]["mention"] == "EMP" and seen["Lead"]["mention"] == "Lead"
    assert seen["Manager"]["names"] == "unknown" and seen["Admin2"]["names"] == "unknown"

    # Named, but typing somebody else's name: refused. Their own, as written or in part: fine.
    r = await c.post(f"{base}/sign", headers=co.h("emp"), json={"kind": "typed", "name": "Lead", "agreed": True})
    assert r.status_code == 422 and "your own name" in r.text
    assert (await c.post(f"{base}/sign", headers=co.h("emp"), json={"kind": "typed", "name": "emp", "agreed": True})).status_code == 200

    # Not written anywhere, and nothing close: refused without asking Nova at all.
    r = await c.post(f"{base}/sign", headers=co.h("admin2"), json={"kind": "drawn", "image": png(), "agreed": True})
    assert r.status_code == 403 and "doesn't name you" in r.text and model.sent == []
    assert (await c.get(base, headers=co.h("admin2"))).json()["names_me"] == "no"

    # A near miss ("Mannager"): Nova reads the close lines. Its answer is checked, not trusted.
    model.script = [say('{"found": true, "mention": "Arjun Mehta"}')]  # words that aren't in the document
    r = await c.post(f"{base}/check", headers=co.h("manager"))
    assert r.json() == {"named": False, "mention": None, "by": "none"}
    shown = model.sent[0]["contents"][0]["parts"][0]["text"]
    assert "Operations: Mannager" in shown and "Both parties agree" not in shown  # only the close lines go to the model
    assert (await c.post(f"{base}/sign", headers=co.h("manager"), json={"kind": "typed", "name": "Manager", "agreed": True})).status_code == 403
    assert len(model.sent) == 1  # and it isn't asked twice

    # In a fresh agreement Nova points at the real words: accepted, and the signature goes beside them.
    r = await send(c, co, word(), audience="people", people=co.ids["manager"])
    base = f"{A}/{r.json()['id']}"
    model.script = [say('Here you go: {"found": true, "mention": "Mannager"}')]
    assert (await c.post(f"{base}/check", headers=co.h("manager"))).json() == {"named": True, "mention": "Mannager", "by": "nova"}
    assert (await c.post(f"{base}/sign", headers=co.h("manager"), json={"kind": "typed", "name": "Manager", "agreed": True})).status_code == 200
    with zipfile.ZipFile(io.BytesIO((await c.get(f"{base}/signed-copy", headers=co.h("manager"))).content)) as z:
        body = z.read("word/document.xml").decode()
        assert "Operations: Mannager</w:t></w:r><w:r><w:rPr><w:i/>" in body

    # Nova saying yes about a different person's name is not enough either.
    r = await send(c, co, word(body=BODY.replace("Mannager", "Maneger and Emp")), audience="people", people=co.ids["manager"])
    base = f"{A}/{r.json()['id']}"
    model.script = [say('{"found": true, "mention": "Emp"}')]
    assert (await c.post(f"{base}/check", headers=co.h("manager"))).json()["named"] is False


async def test_an_admin_can_edit_what_is_around_it_and_remove_it_but_never_its_text(
    crm_client: AsyncClient, session: AsyncSession, co: Company
) -> None:
    c, original = crm_client, word()
    r = await send(c, co, original, audience="people", people=f"{co.ids['emp']},{co.ids['manager']}")
    ident, base = r.json()["id"], f"{A}/{r.json()['id']}"
    assert (await c.post(f"{base}/sign", headers=co.h("emp"), json={"kind": "typed", "name": "Emp", "agreed": True})).status_code == 200

    # A new title, the Lead asked as well, the Manager (who hasn't signed) taken off.
    r = await c.patch(base, headers=co.h("admin"), json={"title": "  Services agreement 2027 ", "add": [co.ids["lead"], co.ids["emp"]], "remove": [co.ids["manager"]]})
    assert r.status_code == 200, r.text
    got = r.json()
    assert got["title"] == "Services agreement 2027" and got["audience"] == "2 people" and got["signed"] == 1 and got["total"] == 2
    assert {s["name"]: s["mention"] for s in got["signers"]} == {"Emp": "EMP", "Lead": "Lead"}
    await session.commit()
    told = (await session.execute(select(Notification).where(Notification.entity_id == uuid.UUID(ident), Notification.user_id == uuid.UUID(co.ids["lead"])))).scalars().all()
    assert [n.title for n in told] == ["Please sign: Services agreement 2027"]
    assert (await c.get(base, headers=co.h("manager"))).status_code == 404  # no longer theirs to see
    # Someone who has signed can't be taken off, and it can't be left with nobody.
    r = await c.patch(base, headers=co.h("admin"), json={"remove": [co.ids["emp"]]})
    assert r.status_code == 409 and "has signed" in r.text
    # The document, its fingerprint and the signature are exactly as they were.
    assert (await c.get(f"{base}/file", headers=co.h("owner"))).content == original
    assert got["sha256"] == hashlib.sha256(original).hexdigest() and got["signers"][0]["typed_name"] == "Emp"

    # Closed, then given 24 more hours: those still to sign are told, and can sign again.
    await session.execute(update(Agreement).where(Agreement.id == uuid.UUID(ident)).values(closes_at=datetime.now(UTC) - timedelta(hours=1)))
    await session.commit()
    assert (await c.post(f"{base}/sign", headers=co.h("lead"), json={"kind": "typed", "name": "Lead", "agreed": True})).status_code == 409
    r = await c.patch(base, headers=co.h("owner"), json={"extend": True})
    assert r.json()["state"] == "open"
    await session.commit()
    again = (await session.execute(select(Notification.user_id).where(Notification.title == "24 more hours to sign: Services agreement 2027"))).scalars().all()
    assert [str(u) for u in again] == [co.ids["lead"]]  # not the one who has signed
    assert (await c.post(f"{base}/sign", headers=co.h("lead"), json={"kind": "typed", "name": "Lead", "agreed": True})).status_code == 200

    # Removed, signatures and all, by an Admin. The audit log keeps what it was and who had signed.
    assert (await c.delete(base, headers=co.h("admin"))).status_code == 204
    assert (await c.get(base, headers=co.h("owner"))).status_code == 404 and (await c.get(A, headers=co.h("emp"))).json()["items"] == []
    await session.commit()
    assert (await session.execute(select(Notification).where(Notification.entity_id == uuid.UUID(ident)))).scalars().all() == []
    assert (await session.execute(select(AgreementSigner).where(AgreementSigner.agreement_id == uuid.UUID(ident)))).scalars().all() == []
    last = (await session.execute(
        select(AuditLog).where(AuditLog.entity_id == uuid.UUID(ident)).order_by(AuditLog.created_at.desc()).limit(1)
    )).scalar_one()  # fmt: skip
    assert last.action == "agreement.removed" and sorted(last.before["signed_by"]) == ["Emp", "Lead"]
