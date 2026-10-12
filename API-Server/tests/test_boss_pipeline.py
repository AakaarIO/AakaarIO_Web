"""BA-T07 — Boss Agent orchestration dry run: decompose, dispatch, retry, escalate."""
import asyncio, os, sys, tempfile, threading
sys.path.insert(0, ".")

os.environ.setdefault("SECRET_KEY", "test")
os.environ.setdefault("GEMINI_API_KEY", "dummy")
_db = os.path.join(tempfile.mkdtemp(), "boss_test.db")
os.environ["DATABASE_URI"] = f"sqlite:///{_db}"

from tests._fake_llm import install
install()

from sqlmodel import SQLModel, Session, select
from app.models import engine
import app.models.pipeline  # noqa: F401
import app.models.integration  # noqa: F401 - outbox table the agents emit into
from app.models.pipeline import GenerationTask, TaskStatus, MAX_RETRIES, AuditEvent
SQLModel.metadata.create_all(engine)

from app.services.audit_service import audit, install_immutability_trigger
from app.agents.boss.task_decomposer import decompose
from app.agents.boss.state_machine import StateMachine, TaskTransitionError
from app.agents.boss.escalation_handler import EscalationHandler
from app.agents.boss.feedback_composer import compose, render_for_prompt
from app.agents.boss.schemas import CheckResult, CheckFailure
from app.agents.boss.orchestrator import boss
from app.agents.blueprint.schemas import PlanConstraints

fails = 0
def check(label, cond, detail=""):
    global fails
    print(("OK   " if cond else "FAIL ") + label + ("" if cond else f"  <- {detail}"))
    fails += (not cond)

sm = StateMachine()
esc = EscalationHandler(sm)

print("== BA-T01 task decomposition ==")
msgs = decompose("proj-1", "user-1", "A CRM for customers and deals", PlanConstraints())
check(f"creates 3 tasks (deploy skipped)", len(msgs) == 3, f"got {len(msgs)}")
bp = next(m for m in msgs if m.agent_id == 1)
be = next(m for m in msgs if m.agent_id == 2)
fe = next(m for m in msgs if m.agent_id == 3)
check("Agent 1 has no dependencies", bp.depends_on == [])
check("Agent 2 depends on Agent 1", be.depends_on == [bp.task_id])
check("Agent 3 depends on Agent 1", fe.depends_on == [bp.task_id])
check("all start PENDING", all(sm.get_task_status(m.task_id) == TaskStatus.PENDING for m in msgs))
check("all retry_count=0", all(sm.get_retry_count(m.task_id) == 0 for m in msgs))
check("payload_hash present and verifies", all(m.payload_hash and m.verify() for m in msgs))
tampered = bp.model_copy(deep=True); tampered.context.prev_outputs = ["injected"]
check("tampered payload fails verify", not tampered.verify())

print("\n== BA-T03 state machine ==")
t = bp.task_id
sm.transition(t, TaskStatus.PENDING, TaskStatus.PROCESSING)
check("PENDING -> PROCESSING", sm.get_task_status(t) == TaskStatus.PROCESSING)
try:
    sm.transition(t, TaskStatus.PROCESSING, TaskStatus.APPROVED)
    check("PROCESSING -> APPROVED rejected", False, "no error")
except TaskTransitionError:
    check("PROCESSING -> APPROVED rejected", True)
sm.transition(t, TaskStatus.PROCESSING, TaskStatus.SUBMITTED)
sm.transition(t, TaskStatus.SUBMITTED, TaskStatus.REVIEWING)
sm.transition(t, TaskStatus.REVIEWING, TaskStatus.APPROVED)
check("reaches APPROVED", sm.get_task_status(t) == TaskStatus.APPROVED)
try:
    sm.transition(t, TaskStatus.APPROVED, TaskStatus.FAILED)
    check("APPROVED -> FAILED rejected (terminal)", False, "no error")
except TaskTransitionError:
    check("APPROVED -> FAILED rejected (terminal)", True)

print("\n== BA-T03 concurrency — exactly one winner ==")
race = decompose("proj-race", "user-1", "race test")[0].task_id
results = []
def attempt():
    try:
        sm.transition(race, TaskStatus.PENDING, TaskStatus.PROCESSING)
        results.append("won")
    except TaskTransitionError:
        results.append("lost")
threads = [threading.Thread(target=attempt) for _ in range(8)]
[th.start() for th in threads]; [th.join() for th in threads]
check(f"8 concurrent transitions -> exactly 1 winner",
      results.count("won") == 1, f"won={results.count('won')} lost={results.count('lost')}")

print("\n== BA-T03 retry_count increments on FAILED -> PENDING ==")
r = decompose("proj-retry", "user-1", "retry test")[0].task_id
for cycle in range(3):
    sm.transition(r, TaskStatus.PENDING, TaskStatus.PROCESSING)
    sm.transition(r, TaskStatus.PROCESSING, TaskStatus.SUBMITTED)
    sm.transition(r, TaskStatus.SUBMITTED, TaskStatus.REVIEWING)
    sm.transition(r, TaskStatus.REVIEWING, TaskStatus.FAILED)
    got = sm.get_retry_count(r)
    check(f"  cycle {cycle+1}: retry_count == {cycle}", got == cycle, f"got {got}")
    if cycle < 2:
        sm.requeue(r)

print("\n== BA-T06 escalation on 3rd failure ==")
check("should_escalate at retry_count>=2", esc.should_escalate(r), f"retry={sm.get_retry_count(r)}")
history = [{"attempt": i+1, "output": f"attempt-{i+1}", "feedback": f"fb-{i+1}"} for i in range(3)]
ticket = esc.escalate(r, from_status=TaskStatus.FAILED, reason="failed 3x", attempt_history=history)
check("status is ESCALATED", sm.get_task_status(r) == TaskStatus.ESCALATED)
check("ticket carries ALL 3 attempts", len(ticket.attempt_history) == 3, str(len(ticket.attempt_history)))
check("no 4th silent retry possible",
      TaskStatus.PENDING not in __import__("app.models.pipeline", fromlist=["VALID_TRANSITIONS"]).VALID_TRANSITIONS[TaskStatus.ESCALATED])

print("\n== BA-T05 feedback composer ==")
results_in = [
    CheckResult(check_id="C1", check_name="Consistency", status="FAIL", severity="BLOCKING",
        failures=[CheckFailure(check="Consistency", detail="orphaned FK deal.supplier_id",
                               affected_file="prisma/schema.prisma", affected_line=42,
                               fix_instruction="Add a 'supplier' table or drop the supplier_id column.")]),
    CheckResult(check_id="C2", check_name="Feasibility", status="FAIL", severity="ADVISORY",
        failures=[CheckFailure(check="Feasibility", severity="ADVISORY", detail="over limit",
                               fix_instruction="Trim or upgrade plan.")]),
    CheckResult(check_id="C3", check_name="FormatValidity", status="PASS"),
]
fb = compose(results_in, agent_id=1, task_id="t-1", retry_number=1)
check("only BLOCKING failures included", len(fb.failures) == 1, str(len(fb.failures)))
check("ADVISORY excluded from failures", all(f.severity == "BLOCKING" for f in fb.failures))
check("passed checks recorded", fb.passed_checks == ["FormatValidity"])
check("every failure has a specific fix_instruction",
      all(f.fix_instruction and "fix the error" not in f.fix_instruction.lower() for f in fb.failures))
rendered = render_for_prompt(fb)
check("rendered feedback names file and line", "prisma/schema.prisma" in rendered and "42" in rendered)
check("payload round-trips to JSON", fb.model_validate_json(fb.model_dump_json()) is not None)

print("\n== BA-T04 audit log ==")
trail = audit.for_task(t)
check(f"blueprint task has an ordered audit trail ({len(trail)} events)", len(trail) >= 4)
check("trail is ordered by sequence",
      [e.sequence for e in trail] == sorted(e.sequence for e in trail))
kinds = [e.event_type for e in trail]
check("records STATE_TRANSITION events", "STATE_TRANSITION" in kinds, str(kinds))
proj_trail = audit.for_project("proj-1")
check(f"project trail reconstructs the run ({len(proj_trail)} events)", len(proj_trail) >= 5)

installed = install_immutability_trigger()
check("immutability trigger installs on sqlite", installed)
if installed:
    from sqlalchemy import text
    for op, stmt in (("UPDATE", "UPDATE audit_events SET event_type='HACKED' WHERE id=(SELECT MIN(id) FROM audit_events)"),
                     ("DELETE", "DELETE FROM audit_events WHERE id=(SELECT MIN(id) FROM audit_events)")):
        try:
            with engine.begin() as conn:
                conn.execute(text(stmt))
            check(f"{op} on audit_events rejected", False, "it succeeded!")
        except Exception as e:
            check(f"{op} on audit_events rejected", "immutable" in str(e).lower(), str(e)[:90])

print("\n== BA-T07 full pipeline dry run (real Blueprint Agent output) ==")
async def full_run():
    return await boss.run("A CRM to manage customers, contacts and deals",
                          user_id="user-1", project_id="proj-full")
out = asyncio.run(full_run())
check("pipeline returns a blueprint", bool(out.get("blueprint")))
check("blueprint has tables", len(out["blueprint"]["db_tables"]) >= 3)
check("both downstream agents dispatched", len(out["downstream"]) == 2, str(out["downstream"]))
check("deploy reported as skipped", "skipped" in out["deploy"])
bp_tasks = [e.task_id for e in audit.for_project("proj-full") if e.event_type == "TASK_APPROVED"]
check("blueprint task was APPROVED in the audit trail", len(bp_tasks) >= 1)
full_trail = audit.for_project("proj-full")
check(f"full run audit trail is complete ({len(full_trail)} events)", len(full_trail) >= 6)
print("   events:", " -> ".join(e.event_type for e in full_trail[:10]))

print(f"\nfailures: {fails}")
raise SystemExit(1 if fails else 0)
