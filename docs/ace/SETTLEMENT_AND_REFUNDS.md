# ACE — Settlement and refunds

## States

`CREATED → ESTIMATED → RESERVED → RUNNING ⇄ PAUSED → SETTLING → SETTLED → (PARTIALLY_)REFUNDED`

Tasks move from RUNNING or PAUSED to SETTLING only through `finish()`. The outcome (success · user_cancel · budget_exceeded · partial_failure · platform_failure · provider_failure · uncertain_usage) is stored on the task. `QUEUED`, `COMPLETED`, `FAILED` and `CANCELLED` exist for callers that need them; settlement treats them as finished-but-unsettled.

## Settlement (`engine.finish`)

1. **Claim.** One atomic `UPDATE … SET status='SETTLING' WHERE status IN (open, finished)`. Only the caller that wins this moves money; duplicates wait for, then return, the final receipt.
2. **Aggregate** the task's billable invocations (exact pico sums), convert with the pinned FX, and convert to credits with the pinned policy (once).
3. **Apply the outcome rule** from `failure_policy`:

| Outcome | Seeded rule | Why |
|---|---|---|
| success | charge measured usage | |
| user_cancel | CHARGE_USAGE | they stopped work that ran |
| budget_exceeded | CHARGE_USAGE | stopped at the authorised ceiling |
| partial_failure | CHARGE_USAGE | something usable was delivered |
| platform_failure | REFUND_ALL | our bug or outage |
| provider_failure | REFUND_ALL | model error or unusable output (Arix error, invalid JSX, 422/503) |
| uncertain_usage | ABSORB | timeout with unknown usage: we absorb it |

   No billable invocation always means 0 credits. That covers cancellation before execution and failure before any billable call.
4. **Ledger:** `capture` (reserved → consumed, key `capture:<task>`) and `release` (reserved → available, key `release:<task>`), in one transaction with the reservation and task updates. Capture is never more than the reservation; any excess is recorded as `uncaptured_credits`.
5. **Receipt** (`/credits/tasks/{id}`) and the `breakdown.settlement` record: billed USD/INR, FX and policy versions, ₹/credit, rounding, rule, measured, captured, released and uncaptured credits. Every settlement can be reproduced from this record.

If step 2–4 crashes, the task stays SETTLING. The job re-runs it after 2 minutes; the keyed ledger rows make the retry safe.

## Provider timeouts

A timeout is recorded as `UNCERTAIN`, not as zero usage. The providers used (Gemini, OpenRouter) offer no after-the-fact usage lookup, so ACE never bills an uncertain call (ABSORB) and reports the count for the margin review. If a provider later offers a usage API, reconciliation can add the cost to internal margin data. It is still never charged to the customer after settlement.

## Budget extension

`checkpoint(task, pause=True)` runs between Boss steps. When measured usage reaches the reservation, the task becomes PAUSED and the run BLOCKED ("Credit budget reached"). The customer calls `POST /credits/tasks/{id}/approve-budget {credits}`. That is an atomic extra hold, refused with 402 if their balance can't cover it, and it resumes the run. Single-request endpoints can't pause mid-call; they're capped at their reservation (excess absorbed). Approval that never comes: the job settles the task as `user_cancel` after 7 days.

## Refunds

- Refunds happen only through ACE, are operator-authorised, and apply only to settled tasks.
- The amount can't exceed the task's captured credits; each refund has its own idempotency key.
- They write a `refund` ledger row and move the task to PARTIALLY_REFUNDED or REFUNDED.
- Every refund is audited with its reason.
- An agent's message can't trigger a refund. No code path exists for that.

## Recovery

`jobs.recover_once()` doesn't release a reservation just because it's old:

| Situation | Action |
|---|---|
| SETTLING for more than 2 minutes | Re-settle (idempotent) |
| Boss task | Follow the run. Settle when it's COMPLETED or FAILED; keep the hold while it's running, BLOCKED or awaiting release; if the run was never created, settle as platform failure after 5 minutes |
| Request task with no heartbeat beyond the policy TTL (30 minutes) | The worker died. Settle the recorded usage under the platform-failure rule (seeded: refund) |
| PAUSED for more than 7 days | Settle as user_cancel |

Reconciliation, every ~hour, compares every wallet with Σ ledger and logs any mismatch as an error. It never auto-corrects; a mismatch is an incident.
