# Worker start prompt: landing page redesign

Paste everything below the line into a new Claude Opus 5.6 session opened at the repo root
(`/home/snow/code/AakaarIO`).

---

You are the builder for the AakaarIO landing page redesign. A planner agent wrote the plan and
will review your work after every phase. The user previews on localhost.

**The job.** Replace the dark home page with a light, minimal one whose centrepiece is a
scroll-driven isometric 3D story: our existing mascots turn an idea (the orange dot from the
logo) into a live product as the visitor scrolls. The full plan is
`UI-Server/docs/LANDING_REDESIGN.md`. Read all of it before writing code. Its section 2
("Decisions") is settled: follow it, and if you think one of them is wrong, say so in your
report instead of working around it.

**Read these first, in this order:**

1. `UI-Server/docs/LANDING_REDESIGN.md`: the plan.
2. `docs/brain/decisions-and-rules.md` and `docs/brain/agent-workflow.md`: repo rules.
3. `UI-Server/AGENTS.md`: this repo is on Next.js 16, which differs from what you know. Read
   the relevant guide in `UI-Server/node_modules/next/dist/docs/` before writing route,
   metadata or layout code. The site is a static export (`next.config.js`), so nothing may
   need a server.
4. `UI-Server/app/page.js`: the current landing page, including the hero prompt handoff to
   `/prompt-entry` that must keep working.
5. `UI-Server/components/mascots/mascots.js` (`createKit`, `Mascot`, `SPECIES`, `EXPRESSIONS`)
   and, as examples of driving a mascot in a small custom scene,
   `UI-Server/app/editor/_components/studio/arix/arixStage.js` and
   `UI-Server/app/prompt-entry/_components/boltStage.js`.
6. `UI-Server/components/common/SmoothScroll.jsx` and `UI-Server/hooks/useSmoothScroll.js`:
   the one Lenis + GSAP ScrollTrigger setup. Use it; do not add a second scroll system.
7. `UI-Server/components/landing/sections/AgentOpsRoom.jsx`: only for its lazy-load and
   render-while-visible pattern. Its scene (`opsRoomStage.js`: dark room, monitors, terminals)
   is the look we are leaving. Do not reuse it.

**What makes this hard, so you spend your effort in the right place:**

- The story scene must be a pure function of scroll progress. `setProgress(p)` sets targets for
  the camera, mascots and props, and scrolling back has to undo everything. Do not build it
  from timers or one-shot triggers; that is the easy version and it breaks on scroll-back.
- Scrolling lagged on this page before, which is why the repo bans blur filters. The canvas
  renders on demand, never while off screen, and Three.js must not be in the first load.
- "Free" means no frames at all: a transparent full-bleed canvas, no window chrome, no terminal
  or code-screen props, no cards around the scene. If a chapter seems to need a screen to make
  its point, find a physical metaphor with shapes instead.
- Minimal is the brief. When unsure whether to add an element, effect or animation, leave it
  out. The micro-animation list in the plan is the full list, not a starting point.

**How to work:**

- Work in `UI-Server/`. Build at the preview route `/home-next`; do not touch `app/page.js`
  until Phase 5. Do not change any other page, `public/brand/theme.css`, or the app tokens in
  `globals.css`.
- New code goes in `UI-Server/components/home/`, styled with one CSS module. No inline style
  objects for layout, no `--landing-zoom`, no new npm packages.
- Branch `feat/landing-light`. One commit per phase, plain conventional message (for example
  `feat(landing): light foundations and nav`), with no `Co-Authored-By` line. Do not push and
  do not merge.
- Never bulk-replace CSS values or font sizes with a script.
- Before reporting a phase: run `npx next build` in `UI-Server/`, open `/home-next` on the dev
  server and check it at 1440 px and 390 px wide, and scroll the story forwards and backwards.
- Do one phase, then stop and report: what you built, what you checked and how, anything that
  does not match the plan, and any question for the planner. Phase 2 is a look-approval gate;
  do not start Phase 3 until you are told to.
- Draft copy in the plan is a draft. Keep to its rules, and check every product claim against
  `docs/brain/features.md` before it goes on the page.

**Start with Phase 0** (plan section 8): the preview route, tokens and base styles, the light
nav, and the empty section shells with the draft copy. Then stop and report.
