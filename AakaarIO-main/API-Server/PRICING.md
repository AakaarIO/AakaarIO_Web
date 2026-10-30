# Pricing & billing

The public pricing page is `UI-Server/app/pricing`. Every price, credit, feature, add-on and policy it shows comes from the versioned price book in `API-Server/app/billing`.

**Sources:**
- `Doc/Aakaario_Pricing_Architecture.docx`
- `Doc/Aakaario_Pricing_Architecture.xlsx`
- `Doc/ORION_Pricing_Architecture.xlsx`

The documents' figures were checked on 19 Sep 2026.

| File | Holds |
|---|---|
| `pricebook.py` | Price book `2026-10-17.1`:<br>• the seven plans (Start → Starter → Builder → Pro → Max → Enterprise → Ecosystem)<br>• the feature matrix<br>• add-ons with eligibility and quotas<br>• the Data Belt configurations<br>• ORION standalone offers and boundaries<br>• credit reference ranges<br>• billing policies |
| `pricing.py` | The price engine: the 20% annual discount and its rounding, quotes, the public book, and a consistency validator |
| `economics.py` | The workbook's unit-economics model in code, plus Builder's review against the guardrails |
| `service.py` | Entitlements, the append-only credit ledger, the margin guardrail, and plan / add-on requests |
| `checkout.py` | Add-on and credit checkout: server-side validation and pricing, orders, verified fulfilment, renewals, cancellation, quantity changes, usage meters, audit trail |
| `payments.py` | Razorpay over its REST API (orders, payment fetch/capture, signature checks). Off unless `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` are set |
| `api.py` | `/api/v1/app/pricing`:<br>• `GET /book`<br>• `GET /quote/{plan}`<br>• `POST /inquiries`<br>• `GET /me`<br>• `GET /me/ledger` |
| `tests/test_addons.py` | 39 tests: catalogue, every validation rule, forged/wrong-amount/uncaptured payments, idempotent verify + webhook replay, pending-order reuse, late conflicting payments, credits, cancel/resume/quantity/renew, meters, Data Belt quotes |
| `tests/test_billing.py` | 18 tests, covering:<br>• the workbook reproduction<br>• all four price variants<br>• Builder's guardrails<br>• entitlements and the ledger<br>• request flows<br>• rate limits |

## Prices

The annual price is the monthly price less 20%:
- **INR** monthly equivalents are rounded down to the whole rupee.
- **USD** monthly equivalents are rounded to the cent.
- **Annual invoices** are the monthly equivalent × 12.

USD prices are the documented international list prices, never an FX conversion of the INR price. Prices exclude taxes, and GST at 18% is added for Indian customers.

| Plan | INR / month | INR, annual (per month) | USD / month | USD, annual (per month) |
|---|---:|---:|---:|---:|
| Start | Free | Free | Free | Free |
| Starter | ₹1,999 | ₹1,599 | $24.99 | $19.99 |
| **Builder (proposed)** | ₹7,499 | ₹5,999 | $99 | $79.20 |
| Pro | ₹15,000 | ₹12,000 | $199 | $159.20 |
| Max | ₹24,999+ | ₹19,999+ | $339+ | $271.20+ |
| Enterprise | ₹50,000+ | ₹40,000+ | $2,499+ | $1,999.20+ |
| Ecosystem | ₹1,20,000+ | ₹96,000+ | $4,249+ | $3,399.20+ |

Enterprise and Ecosystem annual figures are starting equivalents; real contracts are quoted.

## Builder — proposed, pending approval

Builder is not in the source documents. It's published with `status: "proposed"` and has no checkout: its CTA is a waitlist.

The inputs live in `economics.BUILDER_PROPOSED`, and every one of them is an assumption to be approved:
- **Price and credits:** ₹7,499 / $99 for 2,500 credits a month.
- **Model routing:** routed (backend work).
- **Credit mix:** 20% small, 45% normal, 25% large, 10% complex.
- **Expected utilisation:** 60%.
- **Live apps:** 1 always-on app with a shared-DB schema and 3 GB of storage.
- **Sandbox previews:** 12 a month.
- **Support and misc:** ₹400 + ₹150.
- **Top-ups:** ₹3.40 per credit.

### Result, using the workbook's own model

The model reproduces the workbook's results for Starter, Pro and Max. Builder, per customer per month:

| Line | ₹ |
|---|---:|
| Blended model cost per credit | 1.27 |
| Model cost at 100% / at expected use | 3,169 / 1,901 |
| Infrastructure (incl. sandboxes) | 1,187 |
| Payment fees | 262 |
| Support + misc | 550 |
| **Cost to serve at 100% / at expected use** | **5,168 / 3,901** |
| **Gross margin at expected use** | **48.0%** |
| **Gross margin at 100% credit burn** | **31.1%** |
| Break-even credit utilisation | 174% (safe at full burn) |

### Guardrail checks

All six checks pass:

| Check | Result |
|---|---|
| At least 25% margin at expected use | 48.0% |
| At least 10% margin at full burn | 31.1% |
| Top-ups don't undercut the plan's own rate | ₹3.40 ≥ ₹3.00 per credit |
| Per-credit price at or above Pro's | ₹3.00 vs ₹2.50 |
| Pro stays the better deal at Pro's credit volume | Builder topped up to 6,000 credits costs ₹19,399, against Pro's ₹15,000 |
| Builder's top-up isn't cheaper than Pro's | ₹3.40 vs ₹3.25 |

### Effect on break-even

The original model needs **230 paying customers**, at ₹10,009 ARPU and ₹3,321 contribution per customer.

With an *illustrative* mix that adds Builder (Starter 50%, Builder 13%, Pro 25%, Max 8%, Enterprise 3.5%, Ecosystem 0.5%), break-even falls to **219 customers**. Contribution rises to ₹3,490 per customer, and MRR at break-even is ₹22.1 lakh.

The original break-even model doesn't hold unchanged once Builder exists. The real mix has to come from the funnel.

### Before Builder can launch

1. **Approve the inputs above.**
   - The 48% expected margin leaves headroom. Approvers may choose more credits or a lower price instead.
2. **Replace the token and utilisation assumptions with beta measurements.**
   - The workbook marks them as unproven.
3. **Confirm the entitlements in the product.** The Backend and Boss agents don't yet enforce any plan limits. These proposed limits need limit checks wired through the entitlements service:
   - Builder's limited backend
   - Boss orchestration "for supported tasks"
   - the single deployment
   - limited preview/test environments
4. **Register Builder with the payment provider,** with checkout price ids, then set `checkout.available`.

## Universal add-ons & extra credits

18 add-ons in 8 categories, all from `pricebook.ADDONS` (INR, ex-GST): Maintenance L1/L2 (per app), Nova AI Pro/Max, Workforce +10/+25/+50, Intelligence Pro/Max, Storage Optimisation Basic/Pro/Max, Automation (10,000 runs), Standard/Premium connector, and Data Belt Core/Growth/Scale (quoted).

**Rules, enforced in `checkout.py`:**
- eligibility by plan; "included in your plan" is refused
- the ORION CRM requirement: included on Enterprise/Ecosystem; on Max it's granted by contract through `checkout.grant_contract(uid, "orion_crm")`, which has no API endpoint
- one tier per tier group
- Maintenance is per app, only on the buyer's own apps (`sitehost.list_projects`), with one tier per app
- quantity bounds, and the ORION seat cap (60 on Max, per the ORION boundary)
- no duplicate active add-on
- an identical pending cart reuses its order; an overlapping one is refused

**Payment:**
1. The server creates the order and amount: subtotal + 18% GST, in paise.
2. Checkout.js pays.
3. `/checkout/verify` checks the HMAC signature, fetches the payment from Razorpay, and checks order id, amount and currency, capturing if it's only authorised.
4. The webhook (`/webhooks/razorpay`, HMAC-verified) is the backup path.

Fulfilment is a guarded status transition, so a second verify or a webhook replay grants nothing. A late payment for an abandoned order that now conflicts is marked `conflict` for a refund; it is never double-granted.

**Policy (`ADDON_POLICY`):**
- 30-day periods
- cancel at period end
- quantity changes at the next renewal
- manual renewal (no stored-card charging)
- usage warning at 80%

Nova Pro stops at its allowance. Nova Max records overage at ₹1.50 per query; it's shown, not yet invoiced.

**Extra credits:** one-time, at the plan's own rate (Starter ₹3.50, Pro ₹3.25, Max ₹3.00), 100–100,000 in steps of 50. Builder is refused while its rate is pending approval. Credits are added to the ledger as a `topup` only after verified payment.

**Audit:** `billing_orders`, `billing_addon_subscriptions`, `billing_entitlement_events` (append-only) and `billing_usage_events`.

**Without Razorpay keys,** checkout answers `PAYMENTS_NOT_CONFIGURED` and the page sends a stored `addon_request` instead. Data Belt always goes through an `addon_quote`.

**To go live:** set `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` and `RAZORPAY_WEBHOOK_SECRET` in the server `.env`, and point a Razorpay webhook (`payment.captured`, `order.paid`, `payment.failed`) at `/api/v1/app/pricing/webhooks/razorpay`.

## Implemented vs pending

**Implemented and tested:**
- the versioned price book
- price variants and rounding
- the feature matrix
- add-ons and Data Belt
- ORION boundaries
- an entitlements service resolved at request time (`service.entitlements` / `service.can`)
- the append-only credit ledger (balance never below zero; estimates don't move it)
- the margin-guardrail query
- plan requests, the waitlist and sales quotes, stored in `pricing_inquiries`
  - each is emailed to `SALES_EMAIL` when that and SMTP are configured

**Pending — the page labels these honestly:**

| Item | Status |
|---|---|
| **Plan checkout** | Add-ons and credits check out through Razorpay (INR). Plans still go through stored requests, and nothing assigns a plan except the team, so most add-ons are only purchasable once a plan is set on the account. USD needs a second processor. |
| **Metered usage wiring** | `checkout.record_meter` exists. Nova and the automation engine don't call it yet. |
| **Billing-policy enforcement** | Upgrade/downgrade pro-rating, rollover, failed-payment grace and read-only mode, and cancellation all depend on that billing system. They're published as policy, marked "Applies once online billing launches" (`POLICIES[*].enforced = False`). |
| **Agents → ledger** | The ledger API exists, but agents don't record estimates and usage yet. The legacy `User.credits` field is untouched. |
| **Margin alerts** | `service.margin_alerts()` is implemented. It isn't scheduled or wired to a dashboard yet. |
| **Legal and contractual wording** | Code-ownership terms, SLA terms and data residency are pending Terms of Service and contract templates. The page states only what's documented. |
| **USD tax treatment** | Export under LUT needs a CA before the first USD invoice, per the workbook. |
