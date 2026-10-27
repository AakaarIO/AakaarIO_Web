from __future__ import annotations

import pytest

from shared.db.models.api_key import ApiKeyScope, scope_satisfies


@pytest.mark.parametrize(
    ("have", "need", "expected"),
    [
        (ApiKeyScope.READ, ApiKeyScope.READ, True),
        (ApiKeyScope.READ, ApiKeyScope.WRITE, False),
        (ApiKeyScope.WRITE, ApiKeyScope.READ, True),
        (ApiKeyScope.ADMIN, ApiKeyScope.READ, True),
        (ApiKeyScope.ADMIN, ApiKeyScope.WRITE, True),
        (ApiKeyScope.ADMIN, ApiKeyScope.DELETE, True),
        (ApiKeyScope.ADMIN, ApiKeyScope.ADMIN, True),
        (ApiKeyScope.DELETE, ApiKeyScope.ADMIN, False),
        (ApiKeyScope.WRITE, ApiKeyScope.DELETE, False),
    ],
)
def test_scope_satisfies(have: ApiKeyScope, need: ApiKeyScope, expected: bool) -> None:
    assert scope_satisfies(have, need) is expected
