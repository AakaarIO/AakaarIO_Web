# YC demo access

This guide records the dedicated AakaarIO review account created on 2 November
2026 for the YC application and product demo.

## Login details

| Field | Value |
| --- | --- |
| Account name | YC Demo |
| Email | `yc-demo@example.com` |
| Password | `AakaarYC!2026-GRBTRVNipJsp` |
| Current local login URL | <http://localhost:8080/login> |
| Public reviewer URL | Pending deployment or confirmation |
| Sign-in method | Email and password; Google sign-in is not required |

This is an intentionally shared demo login. The email is a placeholder, not a
working inbox. The account currently signs in without an emailed code or an
authenticator code.

**A public URL is required before submitting these details to YC.** A reviewer
cannot reach this machine through `localhost`. The public deployment must use a
database containing this account and its demo entitlements.

## What the account includes

- Complimentary Max-level AakaarIO access for the builder workflow.
- A one-time allowance of **10,000 credits**. These are consumed as the account
  uses AI tools; this setup does not schedule recurring credit grants.
- ORION Basic access through the AakaarIO sign-in handoff.
- A separate ORION workspace owned by the demo account.

The account has no platform administrator privileges and cannot open the
existing personal or AakaarIO operations workspaces. No payment or paid order
was created when granting demo access.

## Suggested review flow

1. Open the site's `/login` page and enter the credentials above.
2. Open `/prompt-entry` to try the builder. For example:

   > Build a clean, minimal website for a neighbourhood bakery. It should show
   > the menu, opening hours, location, a contact form, and a newsletter signup.
   > The audience is local customers, and no customer login is needed.

3. Answer the discovery questions, review the requirements, and continue to
   the project plan and editor. AI requests use the demo account's credits.
4. Open `/workspace/crm` and continue as **YC Demo** to enter ORION.
5. Explore the CRM's leads, contacts, deals, and tasks. This account's workspace
   starts empty; sample customer records have not been added.

AakaarIO registrations and subscription records belong to the separate
**AakaarIO operations** workspace. They are not automatically copied into a
reviewer's personal CRM. App deployment and maintenance events can populate
the customer's own workspace as those events occur.

## Running the current local demo

From the repository root:

```bash
./start.sh
```

| Page | Local URL |
| --- | --- |
| Website | <http://localhost:8080> |
| Password login | <http://localhost:8080/login> |
| Builder | <http://localhost:8080/prompt-entry> |
| AakaarIO-to-ORION handoff | <http://localhost:8080/workspace/crm> |
| ORION web app | <http://localhost:8080/crm> |
| API health | <http://localhost:8080/api/status> |

The Docker gateway serves the product on port 8080. Backend services communicate
over the internal Docker network. `ORION_INTERNAL_WEB_URL` supplies the private
CRM address for availability checks; `ORION_WEB_URL` remains the URL opened in
the browser.

## Database and deployment notes

The demo user, password hash, credit allowance, entitlements, and ORION workspace
were created in the current Docker databases. **A Git clone or pull does not
create this account in another database.** When preparing a separate demo
deployment, restore the appropriate demo database or provision the same review
account and complimentary access there, then test it before sharing the URL.

Keep the configured `PUBLIC_URL` consistent with the URL reviewers will use.
Replace the pending public URL in this guide once the shared deployment is
available. Retain the PostgreSQL volumes when restarting the local stack so
the review account and its data persist.

## Verification completed

On the current local deployment, the following checks passed:

- Email/password login returned a valid session.
- The authenticated wallet reported 10,000 available credits at setup.
- ORION reported the account as entitled and the CRM as online.
- The ORION sign-in handoff provisioned a separate demo workspace.
- Reading leads through the demo account's ORION session succeeded.

These checks establish local login and CRM access. They do not establish public
reviewer access, and they do not represent a completed AI generation or cloud
deployment test.
