# Razorpay payments: plan and runbook

**Status:** Phase 1 (test mode) done in code · **Owner:** AakaarIO team · **Updated:** 2026-10-25

Razorpay is the payment provider. It was already wired up for add-ons, credits and renewals. This round hardened it to the same standard as the parked Stripe work (branch `stripe`, kept because Stripe is invite-only for new Indian accounts).

You can test today with **Razorpay test keys**, which need no KYC. The real account and live keys come once the organisation email is finalised (see [§4](#4-when-the-organisation-email-is-ready)). After that, switching to real payments is configuration plus a short go-live check, not new code.

---

## 1. Tasks

### Phase 1: secure test-mode checkout for add-ons, credits and renewals
- [x] Orders priced on the server only (paise, GST 18%), Razorpay order created with our amount, checked on return
- [x] `POST /checkout/verify`: checkout signature (HMAC over `order_id|payment_id`), then the payment is **re-fetched** from Razorpay and checked for order, amount, currency and `captured`
- [x] `POST /webhooks/razorpay`: raw-body HMAC, **event-id de-duplication** (`billing_provider_events`, header `x-razorpay-event-id`), payment re-fetched instead of trusting the body, `payment.authorized` captured, 502 on provider outage so Razorpay retries, 256 KB body cap
- [x] Idempotent fulfilment: `_fulfil()` only moves an order to `paid` once, whichever of verify or webhook lands first
- [x] **Key mode guard:** `rzp_live_` keys only with `APP_ENV=production`, `rzp_test_` never there, and production requires `RAZORPAY_WEBHOOK_SECRET`. The reason goes to logs only
- [x] Strict id formats on `/checkout/verify` (`order_…`, `pay_…`, 64-hex signature). Payment ids are validated again before they go into a Razorpay URL
- [x] Tests: `tests/test_addons.py` `TestPaymentSecurity` (11) plus the existing payment tests
- [x] `.env.example` entries and this runbook
- [ ] **You:** sign up at Razorpay (any email works for test mode), copy the test keys and run the test pass in §6 A
- [ ] Before go-live: GitHub secret scanning + push protection, gitleaks pre-commit (§5)

### Phase 2a: buy a month of a plan online (no auto-debit)
- [x] Starter, Pro and Max sold online, INR, monthly (Max at its ₹24,999 base): `POST /checkout/plan/preview` · `/checkout/plan`, same order → verify/webhook → `_fulfil()` path as add-ons
- [x] On payment: plan switched, a 30-day `billing_plan_terms` row, the plan's monthly credits granted, a `plan` entitlement event
- [x] Renewal opens 7 days before the end and extends from the end; upgrade (Starter → Pro) replaces the term now
- [x] No self-serve downgrade or change of a contract plan; a plan that changed between checkout and payment is flagged `conflict`, never downgraded
- [x] Unrenewed: 3 days in `grace`, then back to Start (`plan_lapse` event)
- [x] Max includes ORION CRM (ORION Basic): buying Max opens ORION from the header orb
- [x] UI: **Choose Starter** / **Get Pro** / **Get Max** open `PlanCheckout` when the book says `buy_online`; otherwise the request form, as before
- [x] Tests: `TestPlanCheckout` (15), `test_orion_bridge.py` (Max → ORION Basic)
- [x] Checkout shows the AakaarIO logo (`public/checkout-logo.png`, sent as a data URL) and lists UPI first
- [ ] Renewal reminder email 7 days and 1 day before the end
- [ ] Plan status and a Renew button in Settings → Billing
- [ ] Annual and USD billing (needs a monthly credit grant job, below)
- [ ] Monthly credit reset/rollover job (today credits are granted per paid month and never expire, so Pro's 20% rollover cap isn't enforced)
- [ ] No proration: an upgrade mid-month starts a new month at the full price. Decide whether to credit the unused part

### Phase 2b: auto-debit (Razorpay Subscriptions)
- [ ] Plans for Starter, Builder and Pro (month + year) in Razorpay, created by a script, not by hand
- [ ] Subscription checkout (UPI Autopay / card mandate) and activation from `subscription.activated` / `subscription.charged`
- [ ] Dunning: `subscription.pending` / `subscription.halted` → `grace` → `read_only` (`BillingAccount.status` already has these states)

### Phase 3: refunds, disputes and reporting
- [ ] `refund.processed` and `payment.dispute.created` → mark the order, revoke what it granted, alert the team
- [ ] Admin refund action (server-side, audited)
- [ ] Daily reconciliation: Razorpay settlements vs `billing_orders`

### Phase 4: go live (after the org email, see §4)
- [ ] Account activated (KYC), live keys and webhook secret in the secrets manager
- [ ] Go-live checklist (§6 B) done, including a real payment and refund
- [ ] Security checklist (§5) signed off

---

## 2. How it works

<div align="center">
<img src="diagrams/purchase-flow.svg" alt="Purchase to entitlement sequence through Razorpay" width="100%" />
</div>

The same flow as text:

```
Browser                         API-Server                                  Razorpay
───────                         ──────────                                  ────────
Buy add-on ──POST /checkout/orders──► validate + price (server only)
                                billing_orders row (status=created)
                                ──create order (our amount, INR)──────────► order_…
◄──── { key_id, provider_order_id, amount } ──
Checkout.js (checkout.razorpay.com) ─────────────────────────────────────► customer pays
                                                                            (card/UPI data never
                                                                             touches our servers)
handler(resp) ──POST /checkout/verify──► check signature → fetch payment →
                                check order / amount / currency / captured → _fulfil()
                                ◄──── webhook payment.captured / order.paid (signed) ──
                                check signature → de-dup event id → fetch payment →
                                same checks → _fulfil()   (whichever lands first wins)
```

Design rules:
- **Razorpay's hosted checkout.** Card and UPI details are entered in Razorpay's window, so we never store or see them.
- **Prices come from our database, never the browser.** The browser only receives the Razorpay order id and the amount to display.
- **The webhook is the safety net.** If the tab closes after paying, the webhook still grants the order. Both paths call the same idempotent `_fulfil()`.
- **Re-fetch before granting.** We act on the payment as Razorpay's API reports it, not on what the browser or the webhook body says.
- **Late or conflicting payments** (paid after the order expired, and something changed) are marked `conflict` and flagged for refund, never double-granted.

---

## 3. Configuration

```bash
# API-Server/.env (server only, never in UI-Server / NEXT_PUBLIC_*)
RAZORPAY_KEY_ID=rzp_test_...       # sent to the browser for Checkout.js; that's expected
RAZORPAY_KEY_SECRET=...            # never leaves the server
RAZORPAY_WEBHOOK_SECRET=...        # you choose it when creating the webhook (long and random)
APP_ENV=development                # production ⇒ rzp_live_ + webhook secret required
```

Without the key pair, checkout answers `PAYMENTS_NOT_CONFIGURED` (503) and the page offers a purchase request instead. Nothing pretends a payment happened.

### Shared test-mode credentials (dummy, no real money)

The team's Razorpay **test-mode** keys, so anyone can run checkout locally. They can only create test orders; no real payment is possible with them. The repo is private. If it ever becomes public, regenerate these in the dashboard (Test mode → API keys → Regenerate) and update this section.

```bash
# API-Server/.env  (test mode only, never with APP_ENV=production: the server refuses them there)
RAZORPAY_KEY_ID=rzp_test_Ts7GHzdK55M3li
RAZORPAY_KEY_SECRET=0P3hfOFrlVAwdY86PFsn4BPO
APP_ENV=development
```

| What | Value |
| :-- | :-- |
| Account | Razorpay test mode, team account (owner holds the dashboard login) |
| UPI (succeeds / fails) | `success@razorpay` / `failure@razorpay`. UPI must be switched on in Test mode → Payment methods |
| Card | `4100 2800 0000 1007` (Visa), any future expiry, any CVV, OTP page: choose success |
| Webhook secret | not set yet (needs a tunnel, step 3 below) |

**Live keys never go in this file, in git, chat or email.** They go only into the server's secrets manager (§4).

### Local testing (works today)
1. Sign up at [dashboard.razorpay.com](https://dashboard.razorpay.com). Switch to **Test mode** → Account & Settings → API keys → Generate. Test keys don't need KYC.
2. Put the key id and secret in `API-Server/.env`, restart the API (`uv run uvicorn app.cai:app --reload --port 8000`).
3. Webhooks need a public URL. Run a tunnel, e.g. `cloudflared tunnel --url http://localhost:8000`, then in Test mode → Webhooks → Add: `https://<tunnel>/api/v1/app/pricing/webhooks/razorpay`, a long random secret (`openssl rand -hex 32`, also in `RAZORPAY_WEBHOOK_SECRET`), and events `payment.authorized`, `payment.captured`, `payment.failed`, `order.paid`.
4. Buy an add-on on `/pricing`. Test methods:
   - **UPI:** `success@razorpay` (succeeds), `failure@razorpay` (fails)
   - **Cards:** Visa `4100 2800 0000 1007`, Mastercard `5500 6700 0000 1002`, RuPay `6527 6589 0000 1005`, any future expiry, any CVV. Check [Razorpay's test card list](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/test-integration/) for current numbers and failure cards
   - **Netbanking / wallets:** a mock page lets you pick success or failure
5. Dashboard → Webhooks → an event → **Resend** proves de-duplication (the order stays as it was).

---

## 4. When the organisation email is ready

1. **Create (or move) the account** under the organisation email. Turn on **2FA** for every team member and give each person the narrowest **role** they need. Razorpay keys have full API access (there are no restricted keys), so very few people should be able to see or regenerate them.
2. **Run the test pass** (§6 A) with that account's test keys.
3. **Activate the account (KYC):** business type, PAN, GSTIN, bank account, business website and the policy pages Razorpay checks: terms, privacy, refund/cancellation, contact, shipping/delivery (for a digital service, say how it's delivered). Set the support email and phone.
4. **Live webhook:** Live mode → Webhooks → Add `https://<api-domain>/api/v1/app/pricing/webhooks/razorpay` with a new random secret and the same four events.
5. **Live keys:** Live mode → API keys → Generate. The secret is shown once.
6. Put `rzp_live_…`, the secret, the live webhook secret and `APP_ENV=production` in the **secrets manager** (or the host's sensitive env vars). Never in git, Slack or email. Redeploy. The server refuses to take payments if any of these is missing or in the wrong mode.
7. Run the go-live checklist (§6 B). Then the "minor changes" are flipping `checkout.available` for plans sold online (Phase 2).

---

## 5. Security checklist

Built into the code:
- [x] Key secret and webhook secret are server-only. The browser gets only the public key id and an order id.
- [x] **Mode guard:** live keys only in production, test keys never there, production needs the webhook secret.
- [x] Webhook: HMAC-SHA256 over the **raw body**, constant-time compare, 256 KB cap.
- [x] Webhook **event-id de-duplication** (`billing_provider_events`, unique `event_id`), plus fulfilment that is idempotent by status transition. Delivery is at-least-once and can be out of order; both are handled.
- [x] Every grant re-fetches the payment from Razorpay and checks order id, amount, currency and `captured`.
- [x] A provider outage on the webhook returns 502, so Razorpay retries (it retries for 24 h). Only processed events are recorded.
- [x] Strict input formats on the verify route, and payment ids validated before going into a URL path.
- [x] Amounts are integers in paise. No floats in money paths.
- [x] Auth plus **rate limits** on every checkout route (slowapi). The webhook route is public but signature-gated and cheap to reject.
- [x] Errors to the browser are generic. Provider details only go to logs, and logs never contain card data, webhook bodies or keys.
- [x] Every grant, renewal and conflict is written to `billing_entitlement_events`.

Around the code (do once):
- [ ] **Secret scanning:** enable GitHub secret scanning and **push protection** on the repo. Add a [gitleaks](https://github.com/gitleaks/gitleaks) pre-commit hook. Allowlist only the `rzp_test_` key in §3 (it's intentional); any `rzp_live_` match must block the commit.
- [ ] **SAST:** [Semgrep](https://github.com/semgrep/semgrep) (`p/python`, `p/fastapi`, `p/nextjs`, `p/secrets`) and/or GitHub CodeQL in CI.
- [ ] **Dependencies:** Dependabot for `uv.lock` and `package-lock.json`. `pip-audit` / `npm audit` in CI.
- [ ] **Vibe-coded app checklist:** [benavlabs/vibe-check](https://github.com/benavlabs/vibe-check) (MIT) provides `AGENTS.md` rules so AI tools write safer code, a scanner for the deployed URL, and a manual checklist (IDOR, `.env`/`.git` exposure, brute-force). Run its scanner against staging before go-live.
- [ ] **Standards to check against:** [OWASP ASVS](https://github.com/OWASP/ASVS) (L2 for payments) and [OWASP Cheat Sheets](https://cheatsheetseries.owasp.org/) (Authentication, Session Management, Secrets Management).
- [ ] **Headers:** HSTS and X-Frame-Options are already set in `app/cai.py`. Add a CSP on the UI that allows `checkout.razorpay.com` in `script-src` and `frame-src`, and `api.razorpay.com` in `connect-src`.
- [ ] **Rate-limit key behind the proxy:** `limiter` keys on `get_remote_address`. Behind Caddy/ALB, trust `X-Forwarded-For` only from the proxy, otherwise every user shares one bucket.
- [ ] **Account hygiene:** 2FA for everyone, least-privilege roles, a key rotation drill every 6 months, and a written plan for a leaked key (regenerate in the dashboard, then redeploy).
- [ ] A **professional pentest** before scale. The checklists catch basics, not everything.

---

## 6. Test and go-live checklists

**A. Test mode**
- [ ] `success@razorpay` / test card → order `paid`, add-on active, one `activate` event per line
- [ ] Webhook resent from the dashboard → nothing changes (de-dup)
- [ ] Close the tab right after paying → the webhook still grants the order
- [ ] `failure@razorpay` / failed card → order not paid, nothing granted
- [ ] Wrong webhook secret → 400, nothing granted
- [ ] `rzp_live_` key with `APP_ENV=development` → checkout refused

**B. Live**
- [ ] Real small payment with a team card or UPI → granted → refunded from the dashboard
- [ ] Webhook page shows successful deliveries, no failures
- [ ] Statement name and receipt email look right
- [ ] vibe-check scan of the production URL: no FAIL
- [ ] Keys exist only in the secrets manager (`gitleaks detect` on the repo is clean)

---

## 7. Sources
- Razorpay: [Webhook best practices (event id, at-least-once, retries)](https://razorpay.com/docs/webhooks/best-practices/) · [Test integration (test cards, UPI)](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/test-integration/)
- Stripe in India (why it's parked): [Stripe accounts are invite-only in India](https://support.stripe.com/questions/stripe-accounts-are-invite-only-in-india)
- Security: [benavlabs/vibe-check](https://github.com/benavlabs/vibe-check) · [gitleaks](https://github.com/gitleaks/gitleaks) · [Semgrep](https://github.com/semgrep/semgrep) · [OWASP ASVS](https://github.com/OWASP/ASVS) · [OWASP Cheat Sheets](https://cheatsheetseries.owasp.org/)
