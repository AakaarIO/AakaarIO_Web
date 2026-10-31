"""Schema Registry: compatibility policies and record validation (pure)."""

from __future__ import annotations

import pytest

from apps.databelt_api.connectors.base import ColumnSchema as C
from apps.databelt_api.schema_registry.compat import check_compatibility, validate_columns, validate_contract, validate_records

V1 = [C("order_id", "integer", False), C("email", "string", True), C("amount", "integer", True)]


def rules(violations):
    return sorted({(v.rule, v.column) for v in violations})


class TestCompatibility:
    def test_adding_an_optional_column_is_fully_compatible(self):
        v2 = V1 + [C("note", "string", True)]
        assert check_compatibility([(1, V1)], v2, "FULL") == []

    def test_adding_a_required_column_breaks_backward_only(self):
        v2 = V1 + [C("country", "string", False)]
        assert rules(check_compatibility([(1, V1)], v2, "BACKWARD")) == [("BACKWARD", "country")]
        assert check_compatibility([(1, V1)], v2, "FORWARD") == []

    def test_dropping_a_required_column_breaks_forward_only(self):
        v2 = [c for c in V1 if c.name != "order_id"]
        assert rules(check_compatibility([(1, V1)], v2, "FORWARD")) == [("FORWARD", "order_id")]
        assert check_compatibility([(1, V1)], v2, "BACKWARD") == []

    def test_widening_is_backward_safe_but_not_forward(self):
        v2 = [C("order_id", "integer", False), C("email", "string", True), C("amount", "float", True)]
        assert check_compatibility([(1, V1)], v2, "BACKWARD") == []
        assert rules(check_compatibility([(1, V1)], v2, "FORWARD")) == [("FORWARD", "amount")]
        assert rules(check_compatibility([(1, V1)], v2, "FULL")) == [("FORWARD", "amount")]

    def test_narrowing_breaks_backward(self):
        v2 = [C("order_id", "integer", False), C("email", "integer", True), C("amount", "integer", True)]
        assert ("BACKWARD", "email") in rules(check_compatibility([(1, V1)], v2, "BACKWARD"))

    def test_none_allows_anything_and_first_version_always_passes(self):
        assert check_compatibility([(1, V1)], [C("x", "boolean", False)], "NONE") == []
        assert check_compatibility([], V1, "FULL_TRANSITIVE") == []

    def test_transitive_checks_every_published_version(self):
        v2 = V1 + [C("country", "string", True)]
        v3 = [c for c in V1] + [C("country", "string", False)]  # country required now
        # vs latest only (v2 had country, nullable → required): backward violation on nullability
        latest = rules(check_compatibility([(1, V1), (2, v2)], v3, "BACKWARD"))
        transitive = check_compatibility([(1, V1), (2, v2)], v3, "BACKWARD_TRANSITIVE")
        assert latest == [("BACKWARD", "country")]
        assert {v.against_version for v in transitive} == {1, 2}

    def test_unknown_policy_is_refused(self):
        with pytest.raises(ValueError):
            check_compatibility([(1, V1)], V1, "SIDEWAYS")


class TestColumnsAndContract:
    def test_bad_columns_are_refused(self):
        for cols in ([], [{"name": "1x", "data_type": "string"}], [{"name": "a", "data_type": "money"}],
                     [{"name": "a", "data_type": "string"}, {"name": "A", "data_type": "string"}]):
            with pytest.raises(ValueError):
                validate_columns(cols)

    def test_contract_must_reference_real_columns(self):
        with pytest.raises(ValueError):
            validate_contract(V1, {"required": ["ghost"]})
        with pytest.raises(ValueError):
            validate_contract(V1, {"constraints": {"email": {"pattern": "(["}}})
        assert validate_contract(V1, {"required": ["email"], "junk": 1}) == {"required": ["email"]}


class TestRecords:
    CONTRACT = {"required": ["email"], "unique": ["order_id"], "constraints": {"amount": {"min": 0, "max": 1000}, "email": {"pattern": "@"}}}

    def test_valid_rows_pass_coerced_and_bad_rows_explain_why(self):
        rows = [
            {"order_id": 1, "email": "a@x.com", "amount": 10},
            {"order_id": 2, "email": "", "amount": 5},              # required
            {"order_id": 3, "email": "c@x.com", "amount": 5000},     # above max
            {"order_id": 1, "email": "d@x.com", "amount": 1},        # duplicate id
            {"order_id": "four", "email": "e@x.com"},                # wrong type
            {"order_id": 6, "email": "nope", "amount": 1},           # pattern
            {"order_id": 7.0, "email": "g@x.com", "amount": 2, "x": 1},  # unknown column
        ]
        r = validate_records(V1, self.CONTRACT, rows)
        assert [x["row"] for x in r.rejected] == [1, 2, 3, 4, 5, 6]
        assert r.valid == [{"order_id": 1, "email": "a@x.com", "amount": 10}]
        reasons = {x["row"]: " ".join(x["errors"]) for x in r.rejected}
        assert "required" in reasons[1] and "above" in reasons[2] and "more than once" in reasons[3]
        assert "should be integer" in reasons[4] and "format" in reasons[5] and "unknown column" in reasons[6]

    def test_extra_columns_allowed_when_the_contract_says_so(self):
        r = validate_records(V1, {"allow_extra_columns": True}, [{"order_id": 9.0, "x": 1}])
        assert r.valid == [{"order_id": 9, "email": None, "amount": None}]
