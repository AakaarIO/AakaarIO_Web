"""BP-T10 unit tests — follow-up question cleaning (no LLM needed)."""
import os
os.environ.setdefault("ENVIRONMENT", "test")
import sys
sys.path.insert(0, ".")

from agents.blueprint.followup_questions import (
    sanitize_questions, build_prompt, FEATURES, MAX_OPTIONS,
)

fails = 0
def check(label, cond, detail=""):
    global fails
    print(("OK   " if cond else "FAIL ") + label + ("" if cond else f"  <- {detail}"))
    fails += (not cond)

good = {
    "questions": [
        {
            "id": "Payments",
            "question": "Will people pay inside the app?",
            "why": "Decides checkout.",
            "options": [
                {"label": "Yes, one-off", "features_on": ["payments", "rocket_fuel"], "features_off": []},
                {"label": "Monthly plans", "features_on": ["Subscriptions", "payments"]},
                {"label": "No payments", "features_off": ["payments"]},
            ],
        },
        {"id": "accounts", "question": "Do people need accounts?",
         "options": ["Yes", "No"], "allow_custom": False},
    ]
}

print("== BP-T10 cleaning ==")
q = sanitize_questions(good)
check("keeps both valid questions", len(q) == 2, q)
check("id normalised to snake_case", q[0]["id"] == "payments", q[0]["id"])
check("unknown feature dropped", q[0]["options"][0]["features_on"] == ["payments"], q[0]["options"][0])
check("feature case normalised", q[0]["options"][1]["features_on"] == ["subscriptions", "payments"])
check("missing lists default to []", q[0]["options"][2]["features_on"] == [])
check("string options accepted", [o["label"] for o in q[1]["options"]] == ["Yes", "No"])
check("allow_custom false respected", q[1]["allow_custom"] is False)
check("allow_custom defaults to true", q[0]["allow_custom"] is True)

print("\n== BP-T10 filtering ==")
check("already-answered question skipped",
      [x["id"] for x in sanitize_questions(good, answered_ids=["payments"])] == ["accounts"])
one_opt = {"questions": [{"question": "Pick one?", "options": ["Only"]}]}
check("question with < 2 options dropped", sanitize_questions(one_opt) == [])
dupes = {"questions": [{"question": "Q?", "options": ["A", "a", "B"]}]}
check("duplicate option labels removed",
      [o["label"] for o in sanitize_questions(dupes)[0]["options"]] == ["A", "B"])
many = {"questions": [{"question": "Q?", "options": [f"O{i}" for i in range(9)]}]}
check(f"options capped at {MAX_OPTIONS}", len(sanitize_questions(many)[0]["options"]) == MAX_OPTIONS)
same_id = {"questions": [{"id": "x", "question": "A?", "options": ["1", "2"]},
                         {"id": "x", "question": "B?", "options": ["1", "2"]}]}
check("duplicate ids dropped", len(sanitize_questions(same_id)) == 1)
check("limit respected", len(sanitize_questions(good, limit=1)) == 1)
check("id derived from question when missing",
      sanitize_questions({"questions": [{"question": "Who is it for?", "options": ["A", "B"]}]})[0]["id"] == "who_is_it_for")

print("\n== BP-T10 robustness ==")
for bad in (None, "text", [], {"questions": "nope"}, {"questions": [None, 3, {"options": ["a", "b"]}]}):
    check(f"garbage input {bad!r:.30} -> []", sanitize_questions(bad) == [])
long_q = {"questions": [{"question": "x" * 400, "options": ["y" * 200, "z"]}]}
out = sanitize_questions(long_q)[0]
check("long question clipped", len(out["question"]) <= 140)
check("long label clipped", len(out["options"][0]["label"]) <= 48)
check("bare list accepted", len(sanitize_questions(good["questions"])) == 2)

print("\n== BP-T10 prompt ==")
p = build_prompt("<<USER>>idea<<END>>", "MARKETPLACE", ["Seller", "Listing"],
                 [{"id": "payments", "question": "Pay?", "answer": "No"}], 3)
check("prompt carries type + entities", "MARKETPLACE" in p and "Seller, Listing" in p)
check("prompt lists answered questions", "[payments] Pay? -> No" in p)
check("prompt carries limit", "at most 3" in p)
check("feature vocabulary non-empty and snake_case", all(f == f.lower() for f in FEATURES) and len(FEATURES) > 10)

print(f"\n{'ALL PASSED' if not fails else f'{fails} FAILED'}")
sys.exit(1 if fails else 0)
