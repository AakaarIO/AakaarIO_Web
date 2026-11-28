# Open items

**Links:** ← [Features](features.md), [Deploy and operations](deploy-and-ops.md), [Agent workflow](agent-workflow.md)

Tick items off here and add the result to the [Changelog](changelog.md).

- [ ] **Session Manager deploys** so SSH and the home IP stop mattering: IAM role
      `AmazonSSMManagedInstanceCore` on the instance, `aws-cli-v2` + session-manager-plugin
      on the PC, SSH via SSM ProxyCommand, then delete the port-22 rules.
- [ ] **Google Meet in ORION:** switch the server to Google OAuth client `292986749256`
      (project `aakaario-513417`, where the test users are).
- [ ] **Razorpay live keys:** the owner puts them in the server `.env` (never in chat).
- [ ] **Next.js security upgrade** — done to 16.4.6 on the website; check ORION's version.
- [ ] **Website overhaul phases 1–4** ([plan](../../UI-Server/docs/WEBSITE_UI_OVERHAUL.md)),
      including custom 404 and error-recovery screens.
- [ ] Check the live site after each deploy: Build → Templates → Gallery → Deploy → Maintain, and the home hero.
