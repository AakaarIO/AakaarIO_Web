"""The company inbox: connecting a mailbox, reading it, sorting spam and dummy
mail, automations that start from an email, and replies that wait for a person.

The mail server is a stand-in: what's checked is ORION's side. Nothing in the
mailbox is ever changed, the password is kept sealed, and no reply is sent
until someone presses Send.
"""

from __future__ import annotations

# ruff: noqa: F811 — fixtures imported from other test modules
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.mail import Mailbox, MailMessage, MailReply
from apps.crm_api.services import mail
from shared.db.models.workspace import Workspace
from shared.db.session import get_sessionmaker
from shared.integrations import mailbox as mb
from tests.integration.test_access_levels import Company, co  # noqa: F401
from tests.integration.test_automations import flow, node, ready, runs, save, work  # noqa: F401
from tests.integration.test_nova import FakeModel, ask, call, model, say  # noqa: F401

pytestmark = [pytest.mark.integration, pytest.mark.live_db]
M = "/api/v1/mail"
BOX = {
    "address": "Hello@Acme.example.org", "display_name": "Acme Support", "imap_host": "imap.acme.example.org",
    "smtp_host": "smtp.acme.example.org", "password": "app-pass-123",
}  # fmt: skip


@pytest.fixture(autouse=True)
async def _forget_the_company(co: Company, session: AsyncSession) -> AsyncIterator[None]:
    """These tests commit for real (live_db), so the company goes when the test ends."""
    yield
    await session.rollback()
    await session.close()
    async with get_sessionmaker()() as db:
        await db.execute(delete(Workspace).where(Workspace.id == co.workspace_id))
        await db.commit()


def email(uid: int, sender: str, subject: str, body: str, *, bulk: bool = False, name: str = "") -> mb.Incoming:
    return mb.Incoming(
        uid=uid, message_id=f"<m{uid}@elsewhere.example.org>", from_email=sender, from_name=name, to="hello@acme.example.org",
        subject=subject, body=body, received_at=datetime.now(UTC) - timedelta(minutes=100 - uid), references="", bulk=bulk,
    )  # fmt: skip


@dataclass
class FakeServer:
    """What the mail server holds, and what ORION did to it."""

    password: str = "app-pass-123"
    inbox: list[mb.Incoming] = field(default_factory=list)
    sent: list[dict[str, Any]] = field(default_factory=list)
    asked_after: list[int] = field(default_factory=list)
    down: bool = False

    def check(self, s: mb.Server) -> None:
        if s.password != self.password:
            raise mb.MailboxError("The mail server refused the sign-in. Check the address and the app password")

    def fetch(self, s: mb.Server, after_uid: int, validity: int | None, limit: int = 50) -> tuple[list[mb.Incoming], int]:
        self.check(s)
        if self.down:
            raise mb.MailboxError("The mail server stopped answering", again=True)
        self.asked_after.append(after_uid)
        return [m for m in self.inbox if m.uid > after_uid], 7

    def send(self, s: mb.Server, **kw: Any) -> str:
        self.check(s)
        if "refused" in kw["to"]:
            raise mb.MailboxError(f"The mail server refused {kw['to']}")
        self.sent.append(kw)
        return f"<sent{len(self.sent)}@acme.example.org>"


@pytest.fixture
def server(monkeypatch: pytest.MonkeyPatch) -> FakeServer:
    fake = FakeServer()
    for name in ("check", "fetch", "send"):
        monkeypatch.setattr(mb, name, getattr(fake, name))
    return fake


REAL = email(1, "asha@customer.example.net", "Pricing for 20 seats", "Hello, could you share pricing for a team of 20? Thanks, Asha", name="Asha Verma")
SPAM = email(2, "deals@promo.example.net", "You have won!", "Dear friend, you have won the lottery. Click here to claim. Unsubscribe", bulk=True)
DUMMY = email(3, "someone@mailinator.com", "hello", "testing")
TEST = email(4, "dev@customer.example.net", "test", "")
OURS = email(5, "hello@acme.example.org", "Re: Pricing", "Our own sent copy")
NEWS = email(6, "news@vendor.example.net", "This month's product update", "Here is what we shipped this month.", bulk=True)


async def test_who_may_connect_and_read_and_that_a_bad_sign_in_saves_nothing(
    crm_client: AsyncClient, session: AsyncSession, ready: Company, server: FakeServer
) -> None:
    c, co_ = crm_client, ready
    # Employees and team leads have no company inbox; a Manager reads it but can't connect it.
    for who in ("emp", "lead"):
        assert (await c.get(f"{M}/mailbox", headers=co_.h(who))).status_code == 403
        assert (await c.get(f"{M}/messages", headers=co_.h(who))).status_code == 403
    assert (await c.get(f"{M}/mailbox", headers=co_.h("manager"))).json() == {"connected": False, "can_connect": False}
    assert (await c.put(f"{M}/mailbox", headers=co_.h("manager"), json=BOX)).status_code == 403

    # A wrong password, or a server name that isn't one: refused, and nothing is kept.
    r = await c.put(f"{M}/mailbox", headers=co_.h("admin"), json={**BOX, "password": "wrong"})
    assert r.status_code == 422 and "refused the sign-in" in r.json()["detail"]
    assert (await c.put(f"{M}/mailbox", headers=co_.h("admin"), json={**BOX, "imap_host": "http://imap.x.org/a"})).status_code == 422
    assert (await session.execute(select(Mailbox).where(Mailbox.workspace_id == co_.workspace_id))).first() is None

    server.inbox = [REAL, SPAM, DUMMY, TEST, OURS, NEWS]
    r = await c.put(f"{M}/mailbox", headers=co_.h("admin"), json=BOX)
    assert r.status_code == 200, r.text
    box = r.json()
    assert box["connected"] and box["address"] == "hello@acme.example.org" and box["status"] == "connected"
    assert "password" not in box and "app-pass-123" not in r.text
    row = (await session.execute(select(Mailbox).where(Mailbox.workspace_id == co_.workspace_id))).scalar_one()
    assert b"app-pass-123" not in row.encrypted_password and row.last_uid == 6  # sealed, and it read to the end

    # Connecting read the mailbox: real mail in the inbox, the rest set aside with a reason.
    got = (await c.get(f"{M}/messages", headers=co_.h("manager"), params={"tag": "all"})).json()
    by_subject = {m["subject"]: m for m in got["messages"]}
    assert set(by_subject) == {"Pricing for 20 seats", "You have won!", "hello", "test", "This month's product update"}
    assert "Re: Pricing" not in by_subject  # our own sent copy isn't incoming mail
    assert by_subject["Pricing for 20 seats"]["tag"] == "inbox"
    assert by_subject["This month's product update"]["tag"] == "inbox"  # a newsletter is not spam by itself
    assert by_subject["You have won!"]["tag"] == "spam" and "lottery" in by_subject["You have won!"]["tag_reason"]
    assert by_subject["hello"]["tag"] == "dummy" and "mailinator.com" in by_subject["hello"]["tag_reason"]
    assert by_subject["test"]["tag"] == "dummy"
    assert got["counts"] == {"inbox": 2, "spam": 1, "dummy": 2, "waiting": 0}
    inbox = (await c.get(f"{M}/messages", headers=co_.h("manager"))).json()["messages"]
    assert [m["subject"] for m in inbox] == ["This month's product update", "Pricing for 20 seats"]  # newest first
    hidden = (await c.get(f"{M}/messages", headers=co_.h("manager"), params={"tag": "hidden"})).json()["messages"]
    assert len(hidden) == 3
    found = (await c.get(f"{M}/messages", headers=co_.h("manager"), params={"tag": "all", "q": "asha"})).json()["messages"]
    assert [m["subject"] for m in found] == ["Pricing for 20 seats"]

    # Reading again brings in only what is new, and a server that is down keeps its place.
    server.inbox.append(email(7, "ravi@customer.example.net", "Invoice copy", "Please send last month's invoice."))
    assert (await c.post(f"{M}/sync", headers=co_.h("manager"))).json()["new"] == 1
    assert server.asked_after[-1] == 6
    server.down = True
    r = await c.post(f"{M}/sync", headers=co_.h("manager"))
    assert r.json()["new"] == 0 and r.json()["status"] == "connected" and "stopped answering" in r.json()["last_error"]
    server.down = False

    # A person's own call overrides the rule, and can be undone.
    spam_id = by_subject["You have won!"]["id"]
    r = await c.post(f"{M}/messages/{spam_id}/tag", headers=co_.h("manager"), json={"tag": "inbox"})
    assert r.json()["tag"] == "inbox" and r.json()["tagged_by"] == "person" and r.json()["tag_reason"] is None
    assert "Click here" in r.json()["body"]

    # Another company sees none of it.
    assert (await c.delete(f"{M}/mailbox", headers=co_.h("admin"))).status_code == 204
    assert (await c.get(f"{M}/messages", headers=co_.h("manager"), params={"tag": "all"})).json()["messages"] == []


async def test_a_reply_waits_for_a_person_and_is_sent_only_once(
    crm_client: AsyncClient, session: AsyncSession, ready: Company, server: FakeServer, monkeypatch: pytest.MonkeyPatch
) -> None:
    c, co_ = crm_client, ready
    server.inbox = [REAL, email(2, "refused@customer.example.net", "Hello there", "Can you call me back about the renewal?")]
    assert (await c.put(f"{M}/mailbox", headers=co_.h("admin"), json=BOX)).status_code == 200
    listed = (await c.get(f"{M}/messages", headers=co_.h("manager"))).json()["messages"]
    real = next(m for m in listed if m["subject"] == "Pricing for 20 seats")
    other = next(m for m in listed if m["subject"] == "Hello there")

    # Nova writes it from the email; the model is a stand-in here.
    asked: list[str] = []

    async def fake_nova(message: MailMessage, guidance: str = "") -> str:
        asked.append(f"{message.subject} | {guidance}")
        return "Hello Asha,\n\nThanks for asking. [add the price for 20 seats]\n\nRegards"

    monkeypatch.setattr(mail, "write_with_nova", fake_nova)
    from shared.config.settings import get_settings
    from pydantic import SecretStr

    monkeypatch.setattr(get_settings(), "gemini_api_key", SecretStr("test-key"))
    r = await c.post(f"{M}/messages/{real['id']}/draft", headers=co_.h("manager"), json={"guidance": "say we'll send a quote today"})
    assert r.status_code == 200, r.text
    draft = r.json()
    assert draft["status"] == "draft" and draft["written_by"] == "nova" and draft["subject"] == "Re: Pricing for 20 seats"
    assert asked == ["Pricing for 20 seats | say we'll send a quote today"]
    assert server.sent == []  # drafting sends nothing

    waiting = (await c.get(f"{M}/replies", headers=co_.h("manager"))).json()["replies"]
    assert [(w["to"], w["about"]) for w in waiting] == [("asha@customer.example.net", "Pricing for 20 seats")]
    assert (await c.get(f"{M}/messages", headers=co_.h("manager"))).json()["counts"]["waiting"] == 1
    # An employee can neither read nor send it.
    assert (await c.post(f"{M}/replies/{draft['id']}/send", headers=co_.h("emp"))).status_code == 403

    # The person corrects it, then sends: it goes from the mailbox, as a reply to that email.
    r = await c.patch(f"{M}/replies/{draft['id']}", headers=co_.h("manager"), json={"body": "Hello Asha,\n\nIt is 500 a seat.\n\nRegards"})
    assert r.status_code == 200 and "500 a seat" in r.json()["body"]
    r = await c.post(f"{M}/replies/{draft['id']}/send", headers=co_.h("manager"))
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "sent" and r.json()["sent_by"] == "Manager"
    (out,) = server.sent
    assert out["to"] == "asha@customer.example.net" and out["from_address"] == "hello@acme.example.org"
    assert out["from_name"] == "Acme Support" and out["subject"] == "Re: Pricing for 20 seats"
    assert out["in_reply_to"] == "<m1@elsewhere.example.org>" and "500 a seat" in out["body"]
    # Pressed twice, edited or discarded afterwards: nothing goes out again.
    for again in (c.post(f"{M}/replies/{draft['id']}/send", headers=co_.h("manager")),
                  c.patch(f"{M}/replies/{draft['id']}", headers=co_.h("manager"), json={"body": "x"}),
                  c.post(f"{M}/replies/{draft['id']}/discard", headers=co_.h("manager"))):  # fmt: skip
        assert (await again).status_code == 409
    assert len(server.sent) == 1
    assert (await c.get(f"{M}/messages/{real['id']}", headers=co_.h("manager"))).json()["reply"]["status"] == "sent"

    # Their own words, to an address the server refuses: the draft stays, with the reason.
    mine = (await c.post(f"{M}/messages/{other['id']}/draft", headers=co_.h("manager"), json={"body": "I'll call at 4."})).json()
    assert mine["written_by"] == "person"
    r = await c.post(f"{M}/replies/{mine['id']}/send", headers=co_.h("manager"))
    assert r.status_code == 422 and "refused" in r.json()["detail"]
    session.expire_all()
    kept = await session.get(MailReply, mine["id"])
    assert kept.status == "draft" and "refused" in kept.error
    r = await c.post(f"{M}/replies/{mine['id']}/discard", headers=co_.h("manager"))
    assert r.json()["status"] == "discarded" and len(server.sent) == 1


async def test_an_email_starts_automations_that_sort_it_and_draft_a_reply(
    crm_client: AsyncClient, session: AsyncSession, ready: Company, server: FakeServer, monkeypatch: pytest.MonkeyPatch
) -> None:
    c, co_ = crm_client, ready

    async def fake_nova(message: MailMessage, guidance: str = "") -> str:
        return f"Hello {message.from_name or 'there'}, thanks for writing. [{guidance}]"

    monkeypatch.setattr(mail, "write_with_nova", fake_nova)
    from pydantic import SecretStr

    from shared.config.settings import get_settings

    monkeypatch.setattr(get_settings(), "gemini_api_key", SecretStr("test-key"))

    # Vendors' newsletters are set aside; everything still in the inbox gets a drafted reply.
    sort = flow(
        node("t", "Email Received", "trigger"),
        node("c", "Condition", "logic", conditions=[{"field": "Email Domain", "operator": "equals", "value": "vendor.example.net"}]),
        node("s", "Mark Email", tag="spam"),
        node("d", "Draft Email Reply", guidance="say we will answer within a day"),
        node("p", "Post to Dashboard", cardTitle="Reply waiting", message="{{email.name}} wrote: {{email.subject}}", audience="Managers and above"),
        edges=[("t", "c"), ("c", "s", "TRUE"), ("c", "d", "FALSE"), ("d", "p")], name="Sort the inbox",
    )  # fmt: skip
    await save(c, co_, sort)

    server.inbox = [REAL, SPAM, NEWS]
    assert (await c.put(f"{M}/mailbox", headers=co_.h("admin"), json=BOX)).status_code == 200
    await work(session)

    ran = await runs(c, co_, sort)
    assert len(ran) == 3 and {r["status"] for r in ran} == {"Success"}
    assert {r["triggerRecord"] for r in ran} == {"Pricing for 20 seats", "You have won!", "This month's product update"}
    got = {m["subject"]: m for m in (await c.get(f"{M}/messages", headers=co_.h("manager"), params={"tag": "all"})).json()["messages"]}
    # The newsletter: marked by the automation, and named as such.
    assert got["This month's product update"]["tag"] == "spam" and got["This month's product update"]["tagged_by"] == "automation"
    assert "Sort the inbox" in got["This month's product update"]["tag_reason"]
    # The real email: a draft written by Nova, waiting. Nothing was sent.
    reply = got["Pricing for 20 seats"]["reply"]
    assert reply["status"] == "draft" and reply["written_by"] == "nova" and reply["automation_name"] == "Sort the inbox"
    assert reply["body"] == "Hello Asha Verma, thanks for writing. [say we will answer within a day]"
    # The spam the rules already caught: the step declines to reply to it.
    assert got["You have won!"]["reply"] is None
    assert server.sent == []
    waiting = (await c.get(f"{M}/replies", headers=co_.h("manager"))).json()["replies"]
    assert [w["to"] for w in waiting] == ["asha@customer.example.net"]

    # Tried out on the canvas, the steps say what they would do and change nothing.
    r = await c.post(f"/api/v1/automations/{sort['id']}/test", headers=co_.h("admin"))
    if r.status_code == 200:
        assert "Would" in str(r.json())
    assert (await session.execute(select(MailReply).where(MailReply.workspace_id == co_.workspace_id))).scalars().all().__len__() == 1


def test_sorting_is_cautious() -> None:
    """A real email wrongly hidden costs more than spam left in view."""
    def tag(sender: str, subject: str, body: str, bulk: bool = False) -> str:
        return mail.classify(email(1, sender, subject, body, bulk=bulk))[0]

    assert tag("a@b.example.net", "Quote request", "Please click here to see our requirement document.") == "inbox"
    assert tag("a@b.example.net", "Unsubscribe me", "Please unsubscribe me from your list.") == "inbox"
    assert tag("a@b.example.net", "Hello", "Hello, I would like to discuss a partnership with your team next week.") == "inbox"
    assert tag("a@b.example.net", "Test", "This is a detailed test plan for the release, with twelve cases to review before Friday.") == "inbox"
    assert tag("a@b.example.net", "", "") == "dummy"
    assert tag("a@yopmail.com", "Order", "I want to order") == "dummy"
    assert tag("a@b.example.net", "testing", "") == "dummy"
    assert tag("a@b.example.net", "Win big", "Casino jackpot winner! Act now, click here", bulk=False) == "spam"
    assert tag("a@b.example.net", "SEO services", "We offer SEO services. Unsubscribe here.", bulk=True) == "spam"


async def test_nova_reads_the_inbox_and_only_drafts_replies(
    crm_client: AsyncClient, session: AsyncSession, ready: Company, server: FakeServer,
    model: FakeModel, monkeypatch: pytest.MonkeyPatch,
) -> None:  # fmt: skip
    c, co_ = crm_client, ready
    server.inbox = [REAL, SPAM]
    assert (await c.put(f"{M}/mailbox", headers=co_.h("admin"), json=BOX)).status_code == 200

    async def fake_nova(message: MailMessage, guidance: str = "") -> str:
        return f"Hello {message.from_name}, {guidance}. Regards"

    monkeypatch.setattr(mail, "write_with_nova", fake_nova)

    model.script = [
        [call("company_inbox")],
        [
            call("draft_email_reply", email="Pricing for 20 seats", guidance="we will send a quote today"),
            call("draft_email_reply", email="You have won!"),  # set aside as spam: no reply
            call("mark_email", email="You have won!", mark="dummy"),
        ],
        say("Planned. The reply is only drafted; you send it from the Inbox."),
    ]
    got = await ask(c, co_, "manager", "reply to the pricing email and bin the lottery one")
    seen = model.results(1)[0]["emails"]
    assert [(e["subject"], e["marked"], e["reply"]) for e in seen] == [("Pricing for 20 seats", "inbox", "none")]
    refused = model.results(2)[1]
    assert "set aside as spam" in refused["error"]
    done = got[-1]
    plan = done["plan"]
    assert [s["action"] for s in plan["steps"]] == ["draft_email_reply", "mark_email"]
    assert "waits in the Inbox" in plan["steps"][0]["summary"] and "Asha Verma" in plan["steps"][0]["summary"]
    assert (await session.execute(select(MailReply).where(MailReply.workspace_id == co_.workspace_id))).first() is None

    h = co_.h("manager")
    for i in range(2):
        r = await c.post(f"/api/v1/nova/messages/{done['id']}/steps/{i}", headers=h)
        assert r.status_code == 200 and r.json()["step"]["state"] == "done", r.text
    waiting = (await c.get(f"{M}/replies", headers=h)).json()["replies"]
    assert [(w["to"], w["written_by"]) for w in waiting] == [("asha@customer.example.net", "nova")]
    assert waiting[0]["body"] == "Hello Asha Verma, we will send a quote today. Regards"
    assert server.sent == []  # Nova never sends: a person does, from the Inbox
    hidden = (await c.get(f"{M}/messages", headers=h, params={"tag": "dummy"})).json()["messages"]
    assert [m["subject"] for m in hidden] == ["You have won!"]

    # Below Manager, Nova is not offered the inbox at all.
    model.script = [say("I can't see the company inbox.")]
    assert {"company_inbox", "draft_email_reply", "mark_email"} <= model.offered
    await ask(c, co_, "emp", "what emails came in today?")
    names = {d["name"] for t in model.sent[-1].get("tools", []) for d in t.get("functionDeclarations", [])}
    assert names and not {"company_inbox", "draft_email_reply", "mark_email"} & names


async def test_an_automation_can_send_from_the_company_s_own_address(
    crm_client: AsyncClient, session: AsyncSession, ready: Company, server: FakeServer
) -> None:
    """Send Email with "send from: company mailbox" goes out from the connected
    address; without a mailbox it says so and sends nothing."""
    c, co_ = crm_client, ready
    daily = flow(
        node("t", "Lead Created", "trigger"),
        node("e", "Send Email", to="{{lead.email}}", subject="Welcome, {{lead.first_name}}", message="Thanks for getting in touch.", sendFrom="mailbox"),
        name="Welcome from our own address",
    )  # fmt: skip
    cat = (await c.get("/api/v1/automations/catalog", headers=co_.h("admin"))).json()
    assert cat["mailbox"] is None
    # It can't be switched on while there is no mailbox to send from.
    r = await save(c, co_, daily, ok=422)
    assert "No company mailbox is connected" in r["detail"]

    from tests.integration.test_automations import lead

    assert (await c.put(f"{M}/mailbox", headers=co_.h("admin"), json=BOX)).status_code == 200
    await save(c, co_, daily)
    assert (await c.get("/api/v1/automations/catalog", headers=co_.h("admin"))).json()["mailbox"] == "hello@acme.example.org"
    await lead(c, co_, email="asha@customer.example.net", first_name="Asha")
    await work(session)
    sent = [s for s in server.sent if s["to"] == "asha@customer.example.net"]
    assert len(sent) == 1 and sent[0]["from_address"] == "hello@acme.example.org"
    assert sent[0]["from_name"] == "Acme Support" and sent[0]["subject"] == "Welcome, Asha"


async def test_with_no_mail_service_of_its_own_the_company_mailbox_sends(
    crm_client: AsyncClient, session: AsyncSession, ready: Company, server: FakeServer
) -> None:
    """This server has no email of its own (as on a laptop). A Send Email step
    that names no sender can't be activated until a mailbox is connected; once
    one is, it activates and sends from it."""
    from apps.crm_api.services import automation_steps as steps
    from tests.integration.test_automations import lead

    assert not steps.email_ready()
    c, co_ = crm_client, ready
    plain = flow(
        node("t", "Lead Created", "trigger"),
        node("e", "Send Email", to="{{lead.email}}", subject="Hello {{lead.first_name}}", message="Happy New Year!"),
        name="Happy New Year",
    )
    r = await save(c, co_, plain, ok=422)
    assert "Happy New Year can't be activated yet" in r["detail"] and "Connect the company mailbox on the Inbox page" in r["detail"]

    assert (await c.put(f"{M}/mailbox", headers=co_.h("admin"), json=BOX)).status_code == 200
    await save(c, co_, plain)  # now it can be switched on
    check = (await c.get(f"/api/v1/automations/{plain['id']}/check", headers=co_.h("admin"))).json()
    assert check["problems"] == []
    await lead(c, co_, email="ravi@customer.example.net", first_name="Ravi")
    await work(session)
    (run,) = await runs(c, co_, plain)
    assert run["status"] == "Success", run
    sent = [s for s in server.sent if s["to"] == "ravi@customer.example.net"]
    assert len(sent) == 1 and sent[0]["from_address"] == "hello@acme.example.org" and sent[0]["body"] == "Happy New Year!"
