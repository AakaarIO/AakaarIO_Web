# Stripe payments: plan and runbook

**Status:** Phase 1 (test mode) in progress · **Owner:** AakaarIO team · **Started:** 2026-10-24

We're adding Stripe as a payment provider next to the existing Razorpay checkout. Stripe gets built and tested in **test mode** now. You can get **real Stripe test keys today, with no sign-up**: `stripe sandbox create` (see [§3](#3-configuration)). The real Stripe account and live keys come once the organisation email is finalised (see [§4](#4-when-the-organisation-email-is-ready)). After that, switching to real payments is configuration plus a short go-live check, not new code.

---

## 1. Tasks

### Phase 1: test-mode Stripe for add-ons, credits and renewals (no keys needed to build)
- [x] Plan and runbook (this file)
- [x] `app/billing/stripe_provider.py`: Checkout Sessions (hosted page, SDK `stripe==16.0.0`, API `2026-09-30.endive`), session fetch, webhook verification
- [x] Provider switch: `PAYMENT_PROVIDER=razorpay|stripe` (`checkout.provider()`). Pending orders from the other provider are retired
- [x] `POST /api/v1/app/pricing/webhooks/stripe`: raw body, signature check, event de-duplication (`billing_provider_events`), fulfilment
- [x] `POST /api/v1/app/pricing/checkout/stripe/confirm`: return-page fulfilment (server fetches the session; trusts nothing from the browser)
- [x] Key safety guard: live keys only with `APP_ENV=production`, test keys never there; events whose `livemode` doesn't match are ignored
- [x] `billing_orders.provider_order_id` widened to 255 (Stripe session ids are ~66 chars); `billing.models.migrate()` alters Postgres
- [x] UI: `payOrder()` sends Stripe orders to the hosted page (only `https://checkout.stripe.com`), and `/pricing/return` confirms and shows the result
- [x] Tests: `tests/test_stripe_checkout.py` (31): signature valid/missing/wrong/tampered/expired, replayed events, forged webhook body, amount/currency/metadata/livemode mismatch, double fulfilment, delayed methods, another user's session, key guard
- [x] `.env.example` entries and this runbook
- [ ] **You:** get sandbox keys (`stripe sandbox create`) and run the test pass in §6 A with real Stripe test pages
- [ ] Before go-live: GitHub secret scanning + push protection, gitleaks pre-commit (§5)

### Phase 2: self-serve plan subscriptions (Stripe Billing)
- [ ] Products/Prices for Starter, Builder and Pro (INR + USD, month + year), created by a script, not by hand
- [ ] Subscription checkout (`mode=subscription`) and plan activation from `customer.subscription.*` / `invoice.paid`
- [ ] Customer Portal (change plan, cancel, update card, invoices)
- [ ] Dunning: `invoice.payment_failed` → `grace` → `read_only` (`BillingAccount.status` already has these states)
- [ ] Flip `checkout.available` in the price book per plan

### Phase 3: refunds, disputes and reporting
- [ ] `charge.refunded` and `charge.dispute.created` → mark the order, revoke what it granted, alert the team
- [ ] Admin refund action (server-side, audited)
- [ ] Daily reconciliation: Stripe balance transactions vs `billing_orders`

### Phase 4: go live (after the org email, see §4)
- [ ] Live account activated, restricted live key and webhook in the secrets manager
- [ ] Go-live checklist (§6) done, including a real ₹/$ payment and refund
- [ ] Security checklist (§5) signed off

---

## 2. How it works

```
Browser                      API-Server                              Stripe
───────                      ──────────                              ──────
Buy add-on ──POST /checkout/orders──► validate + price (server only)
                             billing_orders row (status=created)
                             ──create Checkout Session (amount from our row,
                               metadata.order_id, Idempotency-Key)──► hosted page URL
◄──────── { checkout_url } ──
redirect ─────────────────────────────────────────────────────────► customer pays (card data
                                                                     never touches our servers)
                             ◄──── webhook checkout.session.completed (signed) ──
                             verify signature → de-dup event id →
                             re-fetch session → check paid / amount / currency / order →
                             _fulfil(order)   (exactly once; already guarded)
◄── redirect /pricing/return?session_id=… ───────────────────────────
POST /checkout/stripe/confirm ► same fulfil path (whichever lands first wins)
```

Design rules:
- **Hosted Checkout.** Card details are entered on Stripe's page, so we stay at the lightest PCI scope (SAQ A) and never store or see card data.
- **Prices come from our database, never the browser.** The session is built from the `billing_orders` row the server priced. The browser only gets a URL.
- **Fulfilment is driven by the webhook.** The return page also confirms, for speed. Both call the same idempotent `_fulfil()`, which only moves `created → paid` once.
- **Re-fetch from Stripe before granting anything.** We act on the session's `payment_status`, `amount_total`, `currency` and `metadata.order_id` as Stripe reports them, not on the webhook body.
- **Delayed payment methods** (`checkout.session.async_payment_succeeded` / `_failed`) are handled. `payment_status` must be `paid`.
- **GST** stays as today: the price is computed with GST and sent as one line amount. For USD (export) there is no GST, matching the price book.

---

## 3. Configuration

```bash
# API-Server/.env (server only, never in UI-Server / NEXT_PUBLIC_*)
PAYMENT_PROVIDER=stripe                   # razorpay (default) | stripe
STRIPE_SECRET_KEY=rk_test_...             # restricted key (preferred) or sk_test_...
STRIPE_WEBHOOK_SECRET=whsec_...           # from `stripe listen` locally, or the dashboard endpoint
STRIPE_PUBLISHABLE_KEY=pk_test_...        # only needed if we move to embedded Checkout / Elements
FRONTEND_URL=http://localhost:8080        # already used for sign-in; Stripe sends people back here
APP_ENV=development                       # production ⇒ live keys required, test keys refused
```

Without `STRIPE_SECRET_KEY` the provider reports "not configured" and checkout answers `PAYMENTS_NOT_CONFIGURED` (503), the same as Razorpay today. Nothing pretends a payment happened.

### Local testing (works today: no organisation email or business verification needed)
```bash
# 0. Stripe CLI (Arch: AUR `stripe-cli-bin`, or npm i -g @stripe/cli)
# 1a. No account yet: a throwaway sandbox with test keys, no registration
stripe sandbox create              # prints test keys → STRIPE_SECRET_KEY in API-Server/.env, PAYMENT_PROVIDER=stripe
#     (later, with the org account: `stripe sandbox claim` to keep it, or make a fresh sandbox there)
# 1b. Or, once the org account exists:
stripe login                                                     # opens the browser once
stripe listen --forward-to localhost:8000/api/v1/app/pricing/webhooks/stripe
#    → prints whsec_...  put it in STRIPE_WEBHOOK_SECRET, restart the API
# 2. Buy an add-on on /pricing → Stripe test page
#    card 4242 4242 4242 4242 · any future expiry · any CVC · any postcode
#    3-D Secure test: 4000 0027 6000 3184 · declined: 4000 0000 0000 0002
# 3. Replay / poke events
stripe trigger checkout.session.completed
stripe events resend evt_...                                     # proves de-duplication
```

---

## 4. When the organisation email is ready

> ⚠️ **Check this first: Stripe India is invite-only.** Stripe's own support page says businesses from India can't sign up through the website and need to request an invite. Since 1 Jan 2026, new Indian accounts also need a live video KYC call (RBI payment aggregator rules). Options, best first:
> 1. **Request an invite** from Stripe India with the org email (good fit if we sell abroad in USD).
> 2. Keep **Razorpay for INR** and use **Stripe for USD/international** (the code supports both; `PAYMENT_PROVIDER` can become per-currency).
> 3. A non-Indian entity (e.g. Stripe Atlas, US) if the company plans one anyway. That's a legal/tax decision, not an engineering one.

**Steps:**
1. **Create the account** with the organisation email (not a personal one). Turn on **2FA** with a passkey or authenticator app (not SMS, which SIM-swapping defeats) for every team member, and invite people with the narrowest **role** they need (Developer / Support / View only).
2. **Sandbox first.** Use a dedicated **sandbox** (Stripe recommends separate sandboxes for local dev and CI over the shared test mode). Dashboard → Developers → API keys. Create a **restricted key** `rk_test_…` with only:
   - Checkout Sessions: **Write** · PaymentIntents: **Read** · Customers: **Write** · Prices/Products: **Write** (Phase 2) · Refunds: **Write** (Phase 3) · Everything else: **None**
3. Put it in `API-Server/.env` as `STRIPE_SECRET_KEY`, run `stripe listen …` (§3) and run the full test pass (§6, part A).
4. **Activate the account.** Business details, PAN/GST, bank account, KYC (video KYC in India), statement descriptor `AAKAARIO`, support email and phone, and the public refund/terms/privacy URLs. Stripe requires these pages.
5. **Live webhook endpoint.** Developers → Webhooks → Add endpoint → `https://<api-domain>/api/v1/app/pricing/webhooks/stripe`, events:
   `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired`
   (Phase 2 adds `customer.subscription.*`, `invoice.paid`, `invoice.payment_failed`. Phase 3 adds `charge.refunded`, `charge.dispute.created`.)
   Copy its `whsec_…`.
6. **Live restricted key** `rk_live_…` with the same permissions as step 2. In the dashboard, restrict it to the **API server's egress IPs**.
7. Put `rk_live_…`, the live `whsec_…`, `PAYMENT_PROVIDER=stripe` and `APP_ENV=production` in the **secrets manager** (AWS Secrets Manager or the host's sensitive env vars). Never put them in git, Slack or email. Redeploy.
8. Run the go-live checklist (§6, part B). Then the "minor changes" are just flipping `checkout.available` for the plans we sell online (Phase 2).

---

## 5. Security checklist

Built into the code:
- [ ] Secret key is server-only. The UI never receives anything but a Checkout URL (and later, at most, `pk_…`).
- [ ] **Restricted key** with least privilege, IP-restricted in live mode.
- [ ] **Mode guard:** the server refuses to start checkout with a live key outside production or a test key in production, and rejects webhook events whose `livemode` doesn't match the key.
- [ ] Webhook: **raw body**, signature verified with Stripe's library (default 5-minute timestamp tolerance against replays), constant-time compare.
- [ ] Webhook **event-id de-duplication** (`billing_provider_events` table, unique `event_id`), plus fulfilment that is idempotent by status transition.
- [ ] Re-fetch the session from Stripe. Grant only if `payment_status == "paid"`, the amount, currency and order id match our row, and the order belongs to the user.
- [ ] **Idempotency-Key** on every create call (`order-<id>`), so retries never create two sessions.
- [ ] Amounts are integers in the smallest unit (paise/cents). No floats anywhere in money paths.
- [ ] Auth plus **rate limits** on every checkout route (slowapi). The webhook route is public but signature-gated and cheap to reject.
- [ ] `success_url` and `cancel_url` are built from `FRONTEND_URL` on the server, never taken from the request (no open redirect). The return page only links back to same-site paths.
- [ ] No `payment_method_types` on sessions (Stripe picks methods dynamically; manage them in the Dashboard). Sessions are tagged with `integration_identifier`.
- [ ] Optional defence in depth: allow only [Stripe's webhook IPs](https://docs.stripe.com/ips) to reach `/webhooks/stripe` at the proxy.
- [ ] Errors to the browser are generic. Provider details only go to logs, and logs never contain card data, full webhook bodies or keys.
- [ ] Every grant, refund and conflict is written to `billing_entitlement_events` (already there).

Around the code (do once):
- [ ] **Secret scanning:** enable GitHub secret scanning and **push protection** on the repo. Add a [gitleaks](https://github.com/gitleaks/gitleaks) pre-commit hook. Stripe keys have maintained patterns in both.
- [ ] **SAST:** [Semgrep](https://github.com/semgrep/semgrep) (`p/python`, `p/fastapi`, `p/nextjs`, `p/secrets`) and/or GitHub CodeQL in CI.
- [ ] **Dependencies:** Dependabot for `uv.lock` and `package-lock.json`. `pip-audit` / `npm audit` in CI. Pin `stripe` to a known version.
- [ ] **Vibe-coded app checklist:** [benavlabs/vibe-check](https://github.com/benavlabs/vibe-check) (MIT) provides `AGENTS.md` rules so AI tools write safer code, a scanner for the deployed URL, and a manual checklist (IDOR, `.env`/`.git` exposure, brute-force). Run its scanner against staging before go-live.
- [ ] **Standards to check against:** [OWASP ASVS](https://github.com/OWASP/ASVS) (L2 for payments) and [OWASP Cheat Sheets](https://cheatsheetseries.owasp.org/) (Authentication, Session Management, Secrets Management, Webhook/SSRF).
- [ ] **Headers:** HSTS and X-Frame-Options are already set in `app/cai.py`. Add a CSP on the UI. Hosted Checkout needs no Stripe script on our pages; Phase 2 embedded/Elements would add `js.stripe.com` to `script-src`/`frame-src`.
- [ ] **Rate-limit key behind the proxy:** `limiter` keys on `get_remote_address`. Behind Caddy/ALB, trust `X-Forwarded-For` only from the proxy, otherwise every user shares one bucket.
- [ ] **Stripe Radar:** keep the default rules on and add "block if CVC fails" and "review if ≥ 3 cards per customer per day". 3-D Secure is automatic (required for Indian cards).
- [ ] **Account hygiene:** 2FA for everyone, least-privilege roles, a key rotation drill every 6 months, and a written plan for a leaked key (roll it in the dashboard, then redeploy).
- [ ] A **professional pentest** before scale. The checklists catch basics, not everything.

---

## 6. Test and go-live checklists

**A. Test mode (sandbox)**
- [ ] 4242 card → order `paid`, add-on active, one `billing_entitlement_events` row
- [ ] Same event resent → nothing changes (de-dup)
- [ ] Webhook arrives before or after the return page → fulfilled exactly once either way
- [ ] Declined card / 3-D Secure failed → order not paid, nothing granted
- [ ] Session expires (`stripe trigger checkout.session.expired`) → order `expired`
- [ ] Tampered body or wrong `whsec` → 400, nothing granted
- [ ] Another user's `session_id` on the confirm route → 404
- [ ] Live key with `APP_ENV=development` → refused

**B. Live**
- [ ] Real small payment with a team card → granted → refunded from the dashboard → Phase 3 revokes
- [ ] Webhook endpoint shows 2xx deliveries. No failures in Developers → Events
- [ ] Statement descriptor and receipt email look right
- [ ] vibe-check scan of production URL: no FAIL
- [ ] Keys exist only in the secrets manager (`gitleaks detect` on the repo is clean)

---

## 7. Sources
- Stripe: [Fulfil orders (Checkout)](https://docs.stripe.com/checkout/fulfillment) · [Secret key best practices](https://docs.stripe.com/keys-best-practices) · [Server-side SDKs (StripeClient)](https://docs.stripe.com/sdks/server-side?lang=python) · [Video KYC / India invite-only](https://support.stripe.com/questions/video-kyc-for-india-onboarding)
- Security: [benavlabs/vibe-check](https://github.com/benavlabs/vibe-check) · [gitleaks](https://github.com/gitleaks/gitleaks) · [Semgrep](https://github.com/semgrep/semgrep) · [OWASP ASVS](https://github.com/OWASP/ASVS) · [OWASP Cheat Sheets](https://cheatsheetseries.owasp.org/)
