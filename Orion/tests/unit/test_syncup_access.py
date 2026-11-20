"""The Sync-up room rule and the request validation, without a database."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from pydantic import ValidationError

from apps.crm_api.routers.syncup import MeetingIn, RoomIn
from apps.crm_api.routers.teams import MembersIn, TeamIn
from apps.crm_api.services.syncup import decide

ME, OTHER, CREATOR, LEAD = (uuid.uuid4() for _ in range(4))


class TestDecide:
    def test_a_member_sees_but_does_not_manage(self) -> None:
        a = decide(ME, admin=False, creator_id=CREATOR, members={ME}, leads={LEAD})
        assert (a.view, a.manage) == (True, False)

    def test_an_outsider_sees_nothing(self) -> None:
        a = decide(OTHER, admin=False, creator_id=CREATOR, members={ME}, leads={LEAD})
        assert (a.view, a.manage) == (False, False)

    @pytest.mark.parametrize("who,admin", [(CREATOR, False), (LEAD, False), (OTHER, True)])
    def test_creator_team_lead_and_admin_manage(self, who: uuid.UUID, admin: bool) -> None:
        a = decide(who, admin=admin, creator_id=CREATOR, members=set(), leads={LEAD})
        assert (a.view, a.manage) == (True, True)

    def test_a_room_whose_creator_left_is_still_manageable_by_admins(self) -> None:
        assert decide(OTHER, admin=True, creator_id=None, members=set(), leads=set()).manage
        assert not decide(OTHER, admin=False, creator_id=None, members=set(), leads=set()).view


class TestValidation:
    def test_full_team_access_needs_a_team(self) -> None:
        with pytest.raises(ValidationError, match="needs a team"):
            RoomIn(name="Standup", access="team")

    def test_names_are_trimmed_and_blank_names_refused(self) -> None:
        assert RoomIn(name="  Daily   standup ").name == "Daily standup"
        assert TeamIn(name=" Sales \t team ").name == "Sales team"
        with pytest.raises(ValidationError):
            RoomIn(name="   ")

    def test_duplicate_people_collapse_and_the_lead_role_wins(self) -> None:
        uid = uuid.uuid4()
        body = MembersIn(
            members=[{"user_id": uid, "role": "member"}, {"user_id": uid, "role": "lead"}]
        )
        assert [(m.user_id, m.role) for m in body.members] == [(uid, "lead")]
        assert RoomIn(name="R", member_ids=[uid, uid]).member_ids == [uid]

    def test_unknown_roles_and_access_are_refused(self) -> None:
        with pytest.raises(ValidationError):
            MembersIn(members=[{"user_id": uuid.uuid4(), "role": "owner"}])
        with pytest.raises(ValidationError):
            RoomIn(name="R", access="public")

    def test_meetings_need_a_timezone_an_order_and_at_most_a_day(self) -> None:
        start = datetime(2026, 12, 1, 10, tzinfo=UTC)
        assert (
            MeetingIn(title="Sync", start_at=start, end_at=start + timedelta(minutes=30)).title
            == "Sync"
        )
        for end, msg in ((start, "after"), (start + timedelta(days=2), "at most a day")):
            with pytest.raises(ValidationError, match=msg):
                MeetingIn(title="Sync", start_at=start, end_at=end)
        with pytest.raises(ValidationError, match="timezone"):
            MeetingIn(
                title="Sync", start_at=datetime(2026, 12, 1, 10), end_at=datetime(2026, 12, 1, 11)
            )
