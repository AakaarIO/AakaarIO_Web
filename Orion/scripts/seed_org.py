"""Create (or update) an organisation and its members from a local CSV.

    python -m scripts.seed_org --csv /secure/path/members.csv
    python -m scripts.seed_org --csv members.csv --workspace "AakaarIO" --slug aakaario
    python -m scripts.seed_org --send-workspace-id --dry-run

The CSV has a header and one row per person:

    email,password,role[,name]

`role` is one of: Owner Group, Owner, Admin, Manager, Team Lead, Employee.
Passwords are read from the file and never printed or logged; keep the file
out of git (the repo .gitignore already ignores *.csv)
and delete it once everyone has signed in and changed their password.

Everyone created (or reset) here must choose their own password on first
sign-in. With --send-welcome each of them also gets an email with the ORION
link, their role and the starting password; someone who already changed their
password is skipped, so re-running never mails a stale password.

--send-workspace-id needs no CSV: it emails every active person already in
the workspace the sign-in link, their email and the Workspace ID, and never a
password. Add --dry-run to list who would get it, or --only EMAIL to send one
copy first.

Idempotent: an existing person keeps their password (pass
--reset-passwords to set it again) and gets the level from the file.
Reporting lines are filled only where empty: Admins and Managers report to
the first Owner, Team Leads to the first Manager, Employees to the first Team
Lead.
"""

from __future__ import annotations

import argparse
import asyncio
import csv
import sys
from pathlib import Path

from sqlalchemy import select

from shared.auth_rbac import levels
from shared.auth_rbac.password import hash_password, verify_password
from shared.auth_rbac.permissions import sync_catalog
from shared.auth_rbac.repository import UserRepository
from shared.auth_rbac.service import AuthService
from shared.db.models.user import User
from shared.db.models.workspace import Workspace
from shared.db.session import get_sessionmaker
from shared.notifications.email import (
    email_ready,
    send_email,
    welcome_body,
    workspace_id_body,
)

ROLE_LEVELS = {
    "owner group": levels.OWNER,
    "owner": levels.OWNER,
    "admin": levels.ADMIN,
    "manager": levels.MANAGER,
    "team lead": levels.TEAM_LEAD,
    "employee": levels.EMPLOYEE,
}


def read_members(path: Path) -> list[dict[str, str]]:
    rows = []
    with path.open(newline="", encoding="utf-8") as fh:
        for n, row in enumerate(csv.DictReader(fh), start=2):
            email = (row.get("email") or "").strip().lower()
            password = (row.get("password") or "").strip()
            role = (row.get("role") or "").strip().lower()
            if not email or "@" not in email:
                raise SystemExit(f"line {n}: missing or bad email")
            if len(password) < 8:
                raise SystemExit(f"line {n}: password must be at least 8 characters")
            if role not in ROLE_LEVELS:
                raise SystemExit(f"line {n}: unknown role {row.get('role')!r}")
            name = (row.get("name") or "").strip() or email.split("@")[0]
            rows.append(
                {"email": email, "password": password, "level": ROLE_LEVELS[role], "name": name}
            )
    if not any(r["level"] == levels.OWNER for r in rows):
        raise SystemExit("the file needs at least one Owner")
    return rows


async def send_workspace_id(args: argparse.Namespace) -> int:
    """Email everyone active in the workspace its ID. No passwords, no changes."""
    if not args.dry_run and not email_ready():
        raise SystemExit("--send-workspace-id needs ORION_SMTP_HOST and ORION_SMTP_FROM set")
    async with get_sessionmaker()() as db:
        ws = (
            (await db.execute(select(Workspace).where(Workspace.slug == args.slug)))
            .scalars()
            .first()
        )
        if ws is None:
            raise SystemExit(f"No workspace with slug {args.slug!r}")
        query = select(User).where(User.workspace_id == ws.id, User.is_active.is_(True))
        if args.only:
            query = query.where(User.email == args.only.strip().lower())
        people = (await db.execute(query.order_by(User.email))).scalars().all()
    print(f"workspace  {ws.id}  ({ws.slug})  {len(people)} people")
    if args.only and not people:
        raise SystemExit(f"{args.only} isn't an active person in {ws.slug}")
    sent = failed = 0
    for user in people:
        if args.dry_run:
            print(f"  would email  {user.email}")
            continue
        try:
            send_email(
                user.email,
                f"Your Workspace ID for {ws.name} on ORION",
                workspace_id_body(
                    name=user.full_name or user.email,
                    workspace=ws.name,
                    workspace_id=str(ws.id),
                    url=args.url,
                    email=user.email,
                ),
            )
            sent += 1
            print(f"  emailed    {user.email}")
        except Exception as exc:  # keep going; report who missed out
            failed += 1
            print(f"  FAILED     {user.email}  ({type(exc).__name__})")
    if not args.dry_run:
        print(f"{sent} emails sent, {failed} failed.")
    return 1 if failed else 0


async def seed(args: argparse.Namespace) -> int:
    members = read_members(Path(args.csv))
    if args.send_welcome and not email_ready():
        raise SystemExit("--send-welcome needs ORION_SMTP_HOST and ORION_SMTP_FROM set")
    async with get_sessionmaker()() as db:
        await sync_catalog(db)
        ws = (
            (await db.execute(select(Workspace).where(Workspace.slug == args.slug)))
            .scalars()
            .first()
        )
        if ws is None:
            ws = Workspace(name=args.workspace, slug=args.slug)
            db.add(ws)
            await db.flush()
            print(f"workspace  {ws.id}  ({ws.slug})  [created]")
        else:
            print(f"workspace  {ws.id}  ({ws.slug})")

        users = UserRepository(db, ws.id)
        people: list[User] = []
        for m in members:
            user = await users.get_by_email(m["email"])
            created = user is None
            if user is None:
                user = await AuthService(db, ws.id).register_user(
                    email=m["email"], full_name=m["name"], password=m["password"]
                )
                user.must_change_password = True
            elif args.reset_passwords:
                user.hashed_password = hash_password(m["password"])
                user.token_version += 1
                user.must_change_password = True
            await levels.apply_level(db, user, m["level"])
            people.append(user)
            print(
                f"  {levels.LEVEL_NAMES[m['level']]:<10} {m['email']}{'  [created]' if created else ''}"
            )

        def first(level: int) -> User | None:
            return next((u for u in people if u.level == level), None)

        boss_for = {
            levels.ADMIN: first(levels.OWNER),
            levels.MANAGER: first(levels.OWNER),
            levels.TEAM_LEAD: first(levels.MANAGER) or first(levels.OWNER),
            levels.EMPLOYEE: first(levels.TEAM_LEAD)
            or first(levels.MANAGER)
            or first(levels.OWNER),
        }
        for user in people:
            boss = boss_for.get(user.level)
            if user.manager_id is None and boss is not None and boss.id != user.id:
                user.manager_id = boss.id
        await db.commit()

        if args.send_welcome:
            sent = 0
            for m, user in zip(members, people, strict=True):
                # only while the starting password from the file is still theirs
                if not user.must_change_password or not verify_password(
                    m["password"], user.hashed_password
                ):
                    print(f"  skipped    {m['email']}  (already chose a password)")
                    continue
                try:
                    send_email(
                        m["email"],
                        f"You're invited to {ws.name} on ORION",
                        welcome_body(
                            name=user.full_name,
                            workspace=ws.name,
                            workspace_id=str(ws.id),
                            role=levels.LEVEL_NAMES[user.level],
                            url=args.url,
                            email=m["email"],
                            password=m["password"],
                        ),
                    )
                    sent += 1
                    print(f"  emailed    {m['email']}")
                except Exception as exc:  # keep going; report who missed out
                    print(f"  FAILED     {m['email']}  ({type(exc).__name__})")
            print(f"{sent} welcome emails sent.")
    print(f"{len(members)} people set up. Delete the CSV once they have signed in.")
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Create an organisation and its members from a CSV."
    )
    parser.add_argument("--csv", help="email,password,role[,name]")
    parser.add_argument("--workspace", default="AakaarIO")
    parser.add_argument("--slug", default="aakaario")
    parser.add_argument("--reset-passwords", action="store_true")
    parser.add_argument("--send-welcome", action="store_true", help="email each person their link")
    parser.add_argument("--url", default="https://orion.aakaario.com/login")
    parser.add_argument(
        "--send-workspace-id",
        action="store_true",
        help="email everyone in the workspace its ID (no CSV, no passwords)",
    )
    parser.add_argument("--dry-run", action="store_true", help="list who would be emailed")
    parser.add_argument("--only", help="send to this one email address only")
    args = parser.parse_args(argv)
    if args.send_workspace_id:
        return asyncio.run(send_workspace_id(args))
    if not args.csv:
        parser.error("--csv is required (or use --send-workspace-id)")
    return asyncio.run(seed(args))


if __name__ == "__main__":
    sys.exit(main())
