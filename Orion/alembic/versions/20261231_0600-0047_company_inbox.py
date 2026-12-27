"""The company inbox: a connected mailbox, the mail read from it, and replies
that wait for a person.

* mailboxes: where to read and send (IMAP and SMTP), with the password as vault
  ciphertext. One shared mailbox per workspace (owner_id empty); a row with an
  owner is that person's own mailbox.
* mail_messages: each email read. The mailbox is never changed; `tag` (inbox,
  spam, dummy) is ORION's own note.
* mail_replies: a reply to one email, a draft until a person sends it.

Revision ID: 0047_company_inbox
Revises: 0046_leave_approver
Create Date: 2026-12-31
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0047_company_inbox"
down_revision: str | None = "0046_leave_approver"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

UUID = postgresql.UUID(as_uuid=True)
TS = sa.DateTime(timezone=True)


def _base(table: str) -> list[sa.Column]:
    return [
        sa.Column("id", UUID, primary_key=True, server_default=sa.text("gen_random_uuid()")),
        sa.Column(
            "workspace_id", UUID, sa.ForeignKey("workspaces.id", ondelete="CASCADE"),
            nullable=False, index=True,
        ),
        sa.Column(
            "created_by", UUID, sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True
        ),
        sa.Column("created_at", TS, nullable=False, server_default=sa.text("now()")),
        sa.Column("updated_at", TS, nullable=False, server_default=sa.text("now()")),
    ]  # fmt: skip


def upgrade() -> None:
    op.create_table(
        "mailboxes",
        *_base("mailboxes"),
        sa.Column("owner_id", UUID, sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=True, index=True),
        sa.Column("address", sa.String(320), nullable=False),
        sa.Column("display_name", sa.String(120), nullable=True),
        sa.Column("imap_host", sa.String(255), nullable=False),
        sa.Column("imap_port", sa.Integer, nullable=False, server_default="993"),
        sa.Column("smtp_host", sa.String(255), nullable=False),
        sa.Column("smtp_port", sa.Integer, nullable=False, server_default="465"),
        sa.Column("username", sa.String(320), nullable=False),
        sa.Column("encrypted_password", sa.LargeBinary, nullable=False),
        sa.Column("status", sa.String(16), nullable=False, server_default="connected"),
        sa.Column("last_uid", sa.BigInteger, nullable=False, server_default="0"),
        sa.Column("uid_validity", sa.BigInteger, nullable=True),
        sa.Column("last_check_at", TS, nullable=True),
        sa.Column("last_error", sa.Text, nullable=True),
    )  # fmt: skip
    op.create_index(
        "uq_mailboxes_company", "mailboxes", ["workspace_id"], unique=True,
        postgresql_where=sa.text("owner_id IS NULL"),
    )  # fmt: skip

    op.create_table(
        "mail_messages",
        *_base("mail_messages"),
        sa.Column("mailbox_id", UUID, sa.ForeignKey("mailboxes.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("uid", sa.BigInteger, nullable=False),
        sa.Column("message_id", sa.String(400), nullable=True),
        sa.Column("refs", sa.Text, nullable=True),
        sa.Column("from_email", sa.String(320), nullable=False, index=True),
        sa.Column("from_name", sa.String(200), nullable=True),
        sa.Column("to_addresses", sa.Text, nullable=True),
        sa.Column("subject", sa.String(300), nullable=False, server_default=""),
        sa.Column("body", sa.Text, nullable=False, server_default=""),
        sa.Column("received_at", TS, nullable=False),
        sa.Column("tag", sa.String(16), nullable=False, server_default="inbox"),
        sa.Column("tag_reason", sa.String(300), nullable=True),
        sa.Column("tagged_by", sa.String(16), nullable=False, server_default="rule"),
        sa.UniqueConstraint("mailbox_id", "uid", name="uq_mail_messages_mailbox_uid"),
        sa.CheckConstraint("tag IN ('inbox', 'spam', 'dummy')", name="ck_mail_messages_tag"),
        sa.CheckConstraint(
            "tagged_by IN ('rule', 'nova', 'automation', 'person')", name="ck_mail_messages_tagged_by"
        ),
    )  # fmt: skip
    op.create_index("ix_mail_messages_list", "mail_messages", ["workspace_id", "tag", "received_at"])

    op.create_table(
        "mail_replies",
        *_base("mail_replies"),
        sa.Column("message_id", UUID, sa.ForeignKey("mail_messages.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("subject", sa.String(300), nullable=False),
        sa.Column("body", sa.Text, nullable=False),
        sa.Column("status", sa.String(16), nullable=False, server_default="draft"),
        sa.Column("written_by", sa.String(16), nullable=False, server_default="person"),
        sa.Column("automation_name", sa.String(120), nullable=True),
        sa.Column("sent_by", UUID, sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("sent_at", TS, nullable=True),
        sa.Column("sent_message_id", sa.String(400), nullable=True),
        sa.Column("error", sa.Text, nullable=True),
        sa.CheckConstraint("status IN ('draft', 'sent', 'discarded')", name="ck_mail_replies_status"),
    )  # fmt: skip
    op.create_index("ix_mail_replies_waiting", "mail_replies", ["workspace_id", "status", "created_at"])


def downgrade() -> None:
    op.drop_table("mail_replies")
    op.drop_table("mail_messages")
    op.drop_table("mailboxes")
