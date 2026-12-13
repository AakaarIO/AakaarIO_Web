"""The nine quality check types, each against real in-memory data."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest

from apps.databelt_api.quality.checks import (
    QualityCheckError,
    check_custom_sql,
    check_duplicate,
    check_freshness,
    check_null,
    check_range,
    check_referential_integrity,
    check_regex,
    check_type,
    check_uniqueness,
)


def test_check_null_finds_none_and_empty_string() -> None:
    result = check_null([{"email": "a@b.com"}, {"email": None}, {"email": ""}], column="email")
    assert result.failed_row_indices == [1, 2]
    assert result.passed_count == 1


def test_check_null_treats_whitespace_only_as_empty() -> None:
    # BUG-012: the Telco rows whose TotalCharges is a single space must fail,
    # like the empty string does (ingest already rejects them as missing).
    rows = [
        {"TotalCharges": "29.85"},
        {"TotalCharges": "1889.5"},
        {"TotalCharges": "108.15"},
        {"TotalCharges": " "},
        {"TotalCharges": "  \t"},
        {"TotalCharges": "\n"},
        {"TotalCharges": ""},
    ]
    result = check_null(rows, column="TotalCharges")
    assert (result.passed_count, result.failed_count) == (3, 4)
    assert result.failed_row_indices == [3, 4, 5, 6]


def test_check_null_keeps_values_with_surrounding_spaces_and_non_strings() -> None:
    rows = [{"x": " a "}, {"x": 0}, {"x": False}, {"x": 0.0}, {"x": []}]
    assert check_null(rows, column="x").failed_count == 0


def test_check_null_all_pass() -> None:
    result = check_null([{"x": "1"}, {"x": "2"}], column="x")
    assert result.failed_count == 0
    assert result.pass_rate == 1.0


def test_check_duplicate_keeps_first_occurrence() -> None:
    records = [{"email": "a@x.com"}, {"email": "b@x.com"}, {"email": "a@x.com"}]
    result = check_duplicate(records, columns=["email"])
    assert result.failed_row_indices == [2]


def test_check_duplicate_composite_key() -> None:
    records = [
        {"first": "Ada", "last": "L"},
        {"first": "Ada", "last": "K"},  # different last name -> not a dupe
        {"first": "Ada", "last": "L"},  # exact repeat -> dupe
    ]
    result = check_duplicate(records, columns=["first", "last"])
    assert result.failed_row_indices == [2]


def test_check_uniqueness_is_duplicate_on_one_column() -> None:
    records = [{"id": "1"}, {"id": "2"}, {"id": "1"}]
    assert check_uniqueness(records, column="id") == check_duplicate(records, columns=["id"])


def test_check_type_integer() -> None:
    result = check_type(
        [{"n": "1"}, {"n": "not-a-number"}, {"n": None}], column="n", expected_type="integer"
    )
    assert result.failed_row_indices == [1]  # null is check_null's job, not this one's


def test_check_type_float() -> None:
    result = check_type([{"n": "1.5"}, {"n": "abc"}], column="n", expected_type="float")
    assert result.failed_row_indices == [1]


def test_check_type_boolean() -> None:
    result = check_type(
        [{"b": "true"}, {"b": "false"}, {"b": "maybe"}], column="b", expected_type="boolean"
    )
    assert result.failed_row_indices == [2]


def test_check_type_unsupported_type_raises() -> None:
    with pytest.raises(QualityCheckError):
        check_type([{"x": "1"}], column="x", expected_type="not-a-real-type")


def test_check_range_min_and_max() -> None:
    records = [{"score": "50"}, {"score": "-1"}, {"score": "101"}, {"score": ""}]
    result = check_range(records, column="score", minimum=0, maximum=100)
    assert result.failed_row_indices == [1, 2]  # empty string is skipped, not a range failure


def test_check_range_non_numeric_fails() -> None:
    result = check_range([{"score": "abc"}], column="score", minimum=0, maximum=100)
    assert result.failed_row_indices == [0]


def test_check_regex_matches_full_string() -> None:
    records = [{"email": "a@b.com"}, {"email": "not-an-email"}, {"email": None}]
    result = check_regex(records, column="email", pattern=r"[^@]+@[^@]+\.[^@]+")
    assert result.failed_row_indices == [1]  # null skipped, same convention as other checks


def test_check_regex_invalid_pattern_raises() -> None:
    with pytest.raises(QualityCheckError):
        check_regex([{"x": "1"}], column="x", pattern="(unclosed")


def test_check_freshness_flags_stale_and_missing() -> None:
    now = datetime(2026, 1, 1, 12, 0, tzinfo=UTC)
    records = [
        {"updated_at": (now - timedelta(minutes=5)).isoformat()},  # fresh
        {"updated_at": (now - timedelta(hours=2)).isoformat()},  # stale
        {"updated_at": None},  # missing -> fails
        {"updated_at": "not-a-date"},  # unparseable -> fails
    ]
    result = check_freshness(records, column="updated_at", max_age_seconds=3600, now=now)
    assert result.failed_row_indices == [1, 2, 3]


def test_check_referential_integrity() -> None:
    records = [{"company_id": "1"}, {"company_id": "999"}, {"company_id": "2"}]
    result = check_referential_integrity(records, column="company_id", valid_values={"1", "2"})
    assert result.failed_row_indices == [1]


def test_check_custom_sql_returns_matching_row_indices() -> None:
    records = [{"score": 10}, {"score": -5}, {"score": 3}]
    result = check_custom_sql(records, sql="SELECT row_index FROM batch WHERE score < 0")
    assert result.failed_row_indices == [1]
    assert result.passed_count == 2


def test_check_custom_sql_without_row_index_column_raises() -> None:
    with pytest.raises(QualityCheckError, match="row_index"):
        check_custom_sql([{"score": 1}], sql="SELECT score FROM batch")


def test_check_custom_sql_invalid_sql_raises() -> None:
    with pytest.raises(QualityCheckError):
        check_custom_sql([{"score": 1}], sql="SELECT this is not valid sql at all")


def test_check_custom_sql_empty_batch() -> None:
    result = check_custom_sql([], sql="SELECT row_index FROM batch WHERE score < 0")
    assert result.total == 0
    assert result.pass_rate == 1.0
