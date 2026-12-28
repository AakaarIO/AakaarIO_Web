# Landing page redesign: light, minimal, scroll-driven

Plan for replacing the home page (`app/page.js`) with a light, minimal page built around one
scroll-driven isometric 3D story told by the existing mascots.

Owner: planner. Builder: one worker agent (Claude Opus 5.6). Written 2026-12-26.
Worker start prompt: [LANDING_WORKER_PROMPT.md](LANDING_WORKER_PROMPT.md).

## 1. What we are making

"Aakaar" means shape. The page tells one story: **an idea takes shape.**

The idea is the orange dot from our logo (`public/assets/aakaar-mark-dot.png`). The visitor
scrolls, the dot travels through an open isometric playground, and at each stop a mascot does
its job on it, until it is a live product with visitors. Every stop is a real stage of the
product pipeline (BuildIO → BlueprintIO → CanvasIO → Code → DeployerIO → MaintenanceIO / ORION).

Three things carry the look, and nothing else:

1. **Paper.** A warm white page, near-black text, a lot of calm space, one accent (brand orange).
2. **Atmosphere.** One soft, slowly moving mesh gradient, like a sky. It appears in exactly two
   places: behind the hero and behind the footer.
3. **Playground.** The isometric 3D world. Its props are Minimal Memphis solids (arches,
   half-discs, cylinders, steps, squiggles, dots) in four flat pastels plus orange.

## 2. Decisions (already made; do not reopen)

| Decision | Why |
|---|---|
| The landing page is light. The app pages stay dark and are not touched. | Asked for: professional and clean |
| Gradients are allowed only as the atmosphere (hero sky, footer sky). Never on buttons, text, cards, borders or icons. | Settles "remove gradient" against "use a mesh gradient": one gradient with a job, none as decoration. Amends the "no gradients" rule in `WEBSITE_UI_OVERHAUL.md` for these two places only |
| The atmosphere is a small fragment shader (simplex noise) on a low-resolution canvas, with a static CSS `radial-gradient()` underneath. No `filter: blur()`, no SVG Gaussian blur. | `decisions-and-rules.md`: blur filters made the landing lag. A low-res shader gives the same diffused look for almost no cost |
| The shader is raw WebGL, not Three.js. | Three.js must stay out of the first load; the hero paints before it arrives |
| The story is one transparent, full-bleed WebGL canvas. No window frames, no terminal mock-ups, no code screens, no cards or boxes around the scene. | Asked for: "keep it free" |
| Reuse the mascot rig (`components/mascots/mascots.js`: `createKit`, `Mascot`, `SPECIES`). Do not reuse `opsRoomStage.js` (dark room, monitors, terminals) or the login room `stage.js` (tied to a background picture). | Same characters everywhere; the old scenes are the look we are leaving |
| Pinning is CSS `position: sticky`. GSAP ScrollTrigger only reports progress. Lenis stays as is. | Fewer moving parts with the existing Lenis + ScrollTrigger setup in `SmoothScroll.jsx` |
| The story canvas renders on demand: every frame while the scroll position is changing, at most 30 fps for idle motion, never when off screen or in a hidden tab. | Keeps the "30 fps canvases" rule for idle work but a scrubbed scene at 30 fps would stutter |
| The `.landing-zoom` / `--landing-zoom: 0.75` system is not used on the new page. Sizes are `rem` and `clamp()`. | It is the cause of the text-scaling problems |
| Native cursor on the landing page. | Minimal; the target cursor rule covers app pages only |
| No new npm packages. `three`, `gsap`, `lenis`, `framer-motion` are already installed. | Nothing here needs more |
| Built at a preview route `/home-next` and swapped into `/` only in the last phase. | `main` auto-deploys; the live home page must never be half-built |

## 3. Design system (landing only)

Scoped to the new page: one stylesheet, `components/home/home.module.css`, with tokens on the
page root. Do not edit `public/brand/theme.css` (shared with the CRM) or the app tokens in
`globals.css`.

### Colour

| Token | Value | Use |
|---|---|---|
| `--paper` | `#FBFAF7` | Page background |
| `--surface` | `#FFFFFF` | Inputs, the nav when scrolled |
| `--ink` | `#16161A` | Headings, body text, primary button fill |
| `--ink-2` | `#55555E` | Secondary text |
| `--line` | `rgba(22, 22, 26, 0.10)` | Hairlines, input borders |
| `--accent` | `var(--c-main, #ff6b00)` | One emphasis per screen, the dot. Not the focus ring: that is `--ink` (orange on paper is 2.74:1, under the 3:1 minimum) |
| `--sky` `--mint` `--butter` `--pink` | `#CFE4FA` `#BFE8D2` `#FFE08A` `#FFC4CF` | Playground props, footer hills (mint), Memphis marks |
| atmosphere stops | `#FFD2B0` `#FFB27A` `#CFE4FA` `#E6DDFB` over `--paper` | The gradient only |

Rules: orange is never used for text below 24 px (it fails contrast on white). The primary
button is ink with white text. Check every text/background pair at 4.5:1 or better.

### Type

Two families, both already loaded: **Sora** for headings, **Inter** for everything else.

| Role | Size | Notes |
|---|---|---|
| Display (hero h1) | `clamp(2.75rem, 6vw, 5rem)` | Sora 600, line-height 1.02, tracking -0.03em |
| h2 | `clamp(2rem, 3.6vw, 3rem)` | Sora 600, line-height 1.1 |
| h3 | `1.25rem` | Sora 600 |
| Body | `1.0625rem` | Inter 400, line-height 1.6, max 62 characters per line |
| Small | `0.875rem` | The smallest text on the page |

### Space and shape

- Spacing scale: 4, 8, 12, 16, 24, 32, 48, 64, 96, 128. Nothing off the scale.
- Section padding: `clamp(72px, 12vh, 128px)` top and bottom. Container 1200 px,
  gutters `clamp(20px, 5vw, 48px)`.
- Buttons and inputs are 48 px tall (never under 44), pill-shaped. Surfaces use a 12 px radius.
- No drop shadows except one soft one under the hero prompt input.

### Motion

One curve, `cubic-bezier(0.2, 0.8, 0.2, 1)`, 120 to 240 ms. Only `transform` and `opacity`.
All of it is off with `prefersReducedMotion()` from `lib/userSettings.js`.

Micro-animations to build (this is the whole list):

- Press: buttons and chips scale to 0.97 on `:active`.
- Hover: the arrow in a button moves 3 px; text links draw an underline.
- Nav: a hairline appears under it once the page is scrolled.
- Hero headline: words rise in once on load, 40 ms apart.
- Prompt input: the placeholder types and erases example ideas; it stops on focus.
- Suggestion chips: clicking one fills the input.
- Hero mascot: Bolt's eyes follow the pointer (`Mascot.lookAt`).
- Story: a six-dot chapter rail fills as you scroll; chapter text cross-fades.
- FAQ: rows open with `grid-template-rows: 0fr → 1fr`.
- Form: the submit button shows three dots, then a tick.

### Memphis marks (2D)

Small inline SVGs: squiggle, half-disc, dot grid, arch. At most two per section, used as
section markers and in the footer sky. Flat fills from the pastel set, no outlines, no rotation
animation.

## 4. Page structure

| # | Section | Content |
|---|---|---|
| 1 | Nav | Logo, Product (scrolls to the story), Pricing, Templates, Sign in, **Start building**. A small `Ctrl/⌘ K` hint opens the existing command palette (`KitHost`). |
| 2 | Hero | h1, one sentence, the prompt input with three suggestion chips. Atmosphere behind. The playground's first island sits below and to the right, with Bolt holding the dot. |
| 3 | Story | Pinned scene, six chapters and a finale (section 5). |
| 4 | What you will be using | Five numbered cards, joined (Blueprint, Editor, Code, Deployer, Maintenance), one open at a time: on hover where they sit side by side, by a press where they are stacked, on touch and from the keyboard. Each with a small drawing of what that part does on a grainy mesh; a real screenshot can take a drawing's place. Under them four smaller facts. See "Phase 4b" in section 10. |
| 4b | ORION | The CRM, in a warm orange panel: its sign (a star in a ring) in ribbed glass, rendered live, a few small cards, and a button that goes to `orion.aakaario.com`. See "Phase 4d" in section 10. |
| 5 | Pricing | One sentence and a link to `/pricing`. Do not copy the price book. |
| 6 | FAQ | The existing questions from `sections/FAQ.js`, restyled, as an accordion. |
| 7 | Closing | h2 and the prompt input again, sitting in the footer sky. |
| 8 | Footer | Section 6 below. |

Removed for good: marquees, the stats row ("10+ tools replaced" and similar unproven numbers),
the six-card capabilities grid, the tabbed simulators (`PromptForm`, `ThemeForm`,
`LaunchSimulator`), the celestial/space backdrop, glitch text, spotlight cards, the noise
overlay, the scroll progress bar, the early-access modal (the product is open: the CTA goes to
`/prompt-entry`).

The hero prompt keeps its current behaviour exactly: `setNavState('heroPrompt', { prompt })`
then `router.push('/prompt-entry')` (see `app/page.js`). An empty prompt still navigates.

### Copy

Draft copy is in section 5. Rules: plain words, short sentences, say what the product does.
Banned: "unleash", "revolutionize", "seamless", "supercharge", "vibe code". Every claim must
match `docs/brain/features.md`; if a feature is not marked done there, do not claim it.

- h1: **Give your idea a shape.**
- Sub: Describe what you want to build. AakaarIO plans it, designs it, writes the code and puts
  it online.
- Chips: "A booking site for my salon", "An online store for handmade candles", "A portfolio
  with a contact form".

## 5. The story

### The world

One long isometric playground laid out on a diagonal, floating on the page with no ground
rectangle and no frame. The camera is orthographic at the classic isometric angle and never
rotates; it only travels along the path and changes zoom. Scrolling down moves it down the
diagonal, so the motion matches the scroll.

- Ground: soft-edged pastel islands joined by a path. Blob shadows only (a radial texture
  under each object); no shadow maps.
- Props: Memphis solids with flat `MeshStandardMaterial` colours. No textures, no screens, no
  text inside the scene.
- Light: `RoomEnvironment` plus one directional light, as the other mascot stages do.
- Mascots: one to three per chapter. All ten only in the finale.

### Chapters

| # | Stage | Mascot | What happens | Heading / line (draft) |
|---|---|---|---|---|
| 0 | Hero | Bolt (robot) | Bolt stands on the first island holding the dot, looks at the pointer. | (hero copy) |
| 1 | Describe · BuildIO | Bolt | The dot drops to the ground and bounces; Bolt catches it and nods. | **Say what you want.** One sentence is enough to start. |
| 2 | Plan · BlueprintIO | Bao (panda) | Bao rolls the dot along the ground; it leaves chalk lines that form a floor plan. | **It gets a plan.** Pages, data and features, laid out before anything is built. |
| 3 | Design · CanvasIO | Kit (fox) | Shapes rise out of the plan lines and take colour as Kit paints. | **It gets a look.** Change anything by clicking on it. |
| 4 | Build · Code | Rex (dino), Mochi (bunny) | They carry and stack the shapes into one small structure; pieces snap together. | **It gets built.** Real code that you own and can export. |
| 5 | Launch · DeployerIO | Pip (penguin) | Pip raises a flag; a bridge extends to the next island. | **It goes live.** Hosting and your domain, set up for you. |
| 6 | Grow · MaintenanceIO, ORION | Remy (cat), Coco (bear) | Small visitors cross the bridge; Coco greets them, Remy keeps watch; trees pop up. | **It keeps running.** Monitoring, fixes and a CRM for the customers who arrive. |
| 7 | Finale | All ten | The camera pulls back to show the whole playground; everyone waves. | **Your turn.** → Start building |

Casting follows the app: Bolt lives on the BuildIO prompt box, the fox is Arix in the editor,
Pip is on DeployerIO, Remy watches MaintenanceIO.

### Engine

New folder `components/home/story/`:

- `Story.jsx`: the section. A tall wrapper (about 80 vh of scroll per chapter) holding a
  sticky, full-viewport container with the canvas, the chapter text and the rail. Lazy-loads
  the stage when the section is within two screens (same approach as `AgentOpsRoom.jsx`).
- `storyStage.js`: Three.js scene.
  `createStoryStage(host, { reducedMotion }) → { setProgress(p), setActive(on), resize(), dispose() }`.
- `chapters.js`: data only (ids, progress ranges, camera position and zoom, cast, copy).

Rules for the engine:

- **The scene is a function of progress.** `setProgress(p)` with `p` from 0 to 1 sets every
  target (camera, each mascot's place, pose and expression, each prop's rise/colour). Scrolling
  back must undo everything. No timers or one-shot triggers for story beats.
- The mascot rig already eases toward its targets (`Mascot.update`), so scrubbing looks smooth
  without extra tweening. Read `arixStage.js` and `boltStage.js` for how to drive a `Mascot`
  outside the login room.
- Idle life (breathing, blinking, small sways) continues when the scroll is still.
- Pixel ratio: at most 1.5 on desktop, 1.25 on phones; step down if frames run long (the
  existing stages do this).
- Handle `webglcontextlost` by showing the poster.

Chapter text is real DOM (`<h2>` and `<p>` per chapter) so it is readable by search engines and
screen readers. The canvas is `aria-hidden`.

### Posters and fallbacks

- Render one still per chapter to `public/home/chapter-N.webp` (add a dev-only `?capture=1`
  helper to export them). The poster for the current chapter shows until the scene is ready,
  so there is never a spinner or an empty box.
- Reduced motion or no WebGL: no pinning. The chapters stack as normal sections, each with its
  poster.
- Phones (under 768 px): the canvas takes the top 58svh of the sticky area and the text sits
  below it; at most two mascots per chapter, five in the finale.

## 6. Footer

Inspired by the reference (light link area that fades into a sky, a giant wordmark sinking
behind rolling hills). Ours, not a copy:

- **Top:** on `--paper`. Left: logo, one line ("Built in India, for builders everywhere."),
  social icons. Right: link columns. Then the copyright line.
- **Scene:** the atmosphere gradient as a sky, fading in from the paper with no hard edge. Flat
  Memphis half-disc clouds. The wordmark "AakaarIO" in white Sora 700 at
  `clamp(64px, 15.5vw, 236px)`, with two layers of mint hills (inline SVG paths, flat fills)
  in front of its lower third. A small village on the hills, and Kit and Bolt with the dot.
  Animated and interactive since Phase 4c (section 10), which also replaced the still picture
  of the two with a small 3D scene.
- The closing CTA (section 7 of the page) sits in the upper part of this sky.

Links: **only routes that exist.** Four columns, listed in `components/home/company.js`:
Product (Start building, Pricing, Templates, Gallery), Company (About, Contact), Legal (Terms
of Service, Privacy Policy, Refunds and cancellation) and Account (Sign in, Sign up). No
`href="#"`.

## 7. "No AI slop" checklist for this page

From the list the user gave. Items that belong to the app (data tables, bulk actions, filters,
sidebar, autosave, optimistic updates, onboarding, destructive-action confirms) are tracked in
`WEBSITE_UI_OVERHAUL.md` phases 2 to 4 and are **out of scope here**. Much of it already exists
in `components/kit/`.

| Item | On the landing page |
|---|---|
| Gradients | Atmosphere only (section 2) |
| Excessive padding | The spacing scale and one section padding value |
| Keyboard covers inputs | The prompt input scrolls into view on focus; uses `--keyboard-inset` from `KeyboardAware` |
| Small buttons | 48 px, 44 px minimum tap target, including nav links and footer links on phones |
| Small text | Nothing under 0.875 rem |
| Text scaling | `rem` and `clamp()` only; test at 200% browser zoom and with a large default font size |
| Spinners | None. Posters, then the scene |
| Double submission | The prompt button is disabled from the first press until navigation (`lib/singleFlight.js`) |
| Raw error messages | Any error text goes through `lib/friendlyError.js` |
| No tap animation | Press state on every button, chip and link |
| Preferences wiped | The typed prompt survives a reload (`usePersistedState`); reduced motion is respected. Nothing on this page writes theme variables on mount |
| No caching | Static export; posters and screenshots are sized `webp` with `width`/`height` set; Three.js is a lazy chunk |
| Blank screen | The page is complete without JavaScript-loaded parts: text, posters and links all render first |
| Command palette, shortcuts | `Ctrl/⌘ K` hint in the nav; `/` focuses the prompt input |
| Form validation | n/a unless a form is added; then `useFormValidation` + `kit/FieldError` |
| Custom 404 | Exists (`app/not-found.js`); restyle is not part of this plan |
| Error recovery | WebGL failure or context loss falls back to posters; the page never breaks |
| Debounce / throttle | Scroll work goes through ScrollTrigger and the GSAP ticker; resize handling is debounced |

## 8. Phases

Each phase ends with `npx next build` passing and a short report. The worker stops after each
phase; the planner reviews before the next one starts.

**Phase 0: foundations.**
Preview route `app/home-next/page.js` (not linked, `robots: noindex`). `home.module.css` with the
tokens, type, spacing, button, chip, input and link styles. Light nav. Empty section shells in
the right order with the draft copy.

**Phase 1: atmosphere and hero.**
`Atmosphere.jsx` (CSS gradient base, then the shader canvas: about 1/8 resolution scaled up,
dithered to avoid banding, 30 fps, paused off screen and in hidden tabs, static with reduced
motion). Hero with the prompt input, chips, handoff to `/prompt-entry`, and the hero
micro-animations.

**Phase 2: story, vertical slice. ← look approval gate**
`Story.jsx`, `storyStage.js`, `chapters.js` with the hero island and chapters 1 and 2 only:
camera travel, Bolt and Bao, the dot, the chalk-line plan, chapter text, the rail, on-demand
rendering. The user approves the look here before the rest is built.

**Phase 3: the rest of the story.**
Chapters 3 to 6 and the finale. Posters and the capture helper. Phone layout, reduced motion
and no-WebGL fallbacks.

**Phase 4: lower page and footer.**
Real-product section, pricing line, FAQ, closing CTA, footer scene.

**Phase 5: swap and clean up.**
Move the new page to `app/page.js`, remove `app/home-next`. Delete the old landing code that
nothing else imports (check each import first: `useGlyphField` is shared with prompt-entry and
`LogoMark` is exported from `sections/Footer.js`). Remove the old landing blocks and the
`.landing-zoom` rules from `globals.css` by hand, never with a bulk replace. Update
`docs/brain/changelog.md`, `features.md`, `decisions-and-rules.md` and tick Phase 1 in
`WEBSITE_UI_OVERHAUL.md`.

## 9. Done means

- First load of `/` does not include Three.js; the headline is the largest paint and shows
  without waiting for any canvas.
- Lighthouse on a phone profile: performance 90+, accessibility 95+, no layout shift from fonts
  or posters.
- The story holds 50 fps or better on a mid-range laptop and does not drop scroll frames; the
  canvas draws nothing while off screen.
- Scrolling backwards through the story undoes it exactly.
- Works at 360 px wide, at 200% zoom, with reduced motion, with WebGL off, and by keyboard
  alone (visible focus ring, sensible tab order).
- No gradient outside the two atmosphere areas, no text under 0.875 rem, no `href="#"`.
- No change to any other page.

## 10. Review log

**Phase 0, reviewed 2026-12-26 (`a5425c1`): accepted.**

- Copy: the wording in `components/home/` is now the source of truth; the drafts in sections 4
  and 5 above are superseded where they differ (launch, grow, plan and pricing lines).
- Focus ring is ink, not orange (token table updated).
- FAQ answers are rewritten in Phase 4. Each is checked against `docs/brain/features.md` and
  the price book; a claim with no support (for example "encrypted at rest") is left out.
- Real-product section: no mock-ups. If real screenshots are not available by Phase 4 it ships
  as text only.
- Phase 5 additions: change the `'^/?$'` entry in `skeletonLayouts.js` to `'none'` and remove
  the unused `landing` skeleton layout.
- Not part of this branch, each its own PR:
  - `app/loading.js` wraps every page in a Suspense boundary, so page text is hidden until an
    inline script reveals it (that script waits for fonts and in-view images, up to 500 ms).
    `NavSkeleton.jsx` records that a root `loading.js` was deliberately avoided. Removing it is
    a site-wide change that needs the user's go-ahead; the "headline without waiting" check in
    section 9 depends on it.
  - `KitHost`: closing the command palette loses keyboard focus, and the palette can only be
    opened by a key event (the nav hint fakes one). Fix: return focus on close and export an
    `openPalette()` action.

**Phase 1, reviewed 2026-12-26 (`be584a7`, PR #157): accepted.**

- Accepted changes from the plan: the typed placeholder runs through its ideas once and then
  rests; the submit button shows the dots but no tick (the page changes at that point); Bolt's
  eyes following the pointer moves to Phase 2.
- The sky's orange patch is capped at 0.55 so secondary text stays at 4.65:1 or better on any
  point of it. Do not raise it, in `sky.js` or in the `.sky` CSS.
- `app/loading.js` is removed in PR #158 (the user approved it). The `KitHost` palette fix is
  still open.
- Watch item for Phase 5: on a simulated slow phone the main text of `/home-next` appears at
  about 3.2 s (measured before #158). Measure again after #158. If it is still over 2.5 s, the
  likely cause is the shared layout (five font families in one blocking stylesheet, the
  site-wide script weight), which is a separate PR, not part of this branch.

**Phase 2 rulings (given before it starts).**

- **One canvas, starting in the hero.** The hero is chapter 0 of the story, not a separate
  scene. One tall wrapper holds the hero and the chapters; inside it one sticky, full-viewport,
  transparent canvas sits above the sky and below the text. The camera travels from the hero
  island into chapter 1 without a cut. One WebGL context for the story (the sky keeps its own
  small one).
- **Hero layout on desktop:** text on the left as now, the first island with Bolt in the right
  half. Nothing in the scene may sit behind the headline, the sentence or the prompt box.
- **Phones:** the hero shows no 3D. The stage is created when the visitor gets within a screen
  of chapter 1, so the first screen stays light.
- **Loading:** Three.js and the stage load after the browser is idle (as the sky does), never
  in the first load. Until posters exist (Phase 3) the canvas simply fades in.
- **The worker must look at its own renders.** Headless Chromium needs software WebGL switched
  on for this; screenshots at several scroll positions are part of the Phase 2 report.

**Phase 2, reviewed 2026-12-27 (`69940b2`, PR #157): code accepted with one fix. The look is
the user's call.**

- Accepted changes from the plan: Bao rolls the dot along the first wall only; the speech bubble
  in chapter 1; one full screen of scroll per chapter; positions counted in chapters, not 0 to 1;
  on phones the scene fades into the paper colour above the text.
- **Fix first (crash):** `Story.jsx` calls `scene.checkVisibility()`, which Safari before 17.4
  does not have. It throws inside the effect and takes the page down on those iPhones. Test
  `scene.offsetHeight === 0` instead. Old browsers must end up on the plain sections, never on
  an error.
- **Bring `main` into the branch** (merge, no force push). The branch still has
  `app/loading.js`; the no-script fallback only works once #158 is in.
- Not checked by the planner: the page in a real browser. Frame times on a real GPU are still
  unmeasured.

**Phase 3 rulings.**

- **The dot is the only ball in the world.** Swap the white ball on the first chapter's island
  for another Memphis solid. No other spheres as props in later chapters.
- **Setup stall (about 0.25 s for the lighting):** find where the time goes and try to get every
  setup task under 100 ms: first a smaller environment map (check the options in the installed
  `three`), then lights only if side-by-side screenshots show no loss. If neither holds the
  look, keep it and say so. It must never run before the browser is idle.
- **One file per chapter** for the beats (a pure function of that chapter's own progress), so
  six chapters and the finale do not become one long function. Mascots are built in idle slices
  before the camera reaches them, not all at setup.
- **Report frame times at the finale** (ten mascots on screen) as well as mid-story. If it
  cannot hold the budget, fewer mascots move at once; the count on screen stays ten.
- **Posters** (`public/home/chapter-N.webp`) show until the stage is ready, as planned.
- **Tablet widths (768 to 1100 px)** get their own screenshots in the report.

**Phase 3, reviewed 2026-12-27 (`f7dbae8`, PR #157): accepted.**

- Checked in code and in the fresh build: `checkVisibility` is gone; `main` is merged
  (`app/loading.js` removed); Three.js and the capture helper are not in the first load; the
  commit touches only `components/home/`, `public/home/` and this file.
- Accepted as they are: the setup stall at 120 to 130 ms (a smaller map and lights only were
  both tried); the finale at about 36 fps on a processor slowed three times (over 80 fps
  unslowed); Tab skipping the finale's link until the finale is on screen (the same link is in
  the nav and the closing section); the joined mascot parts, the stand-in font and the nav fix.
- **Section 9 changes:** on desktop the largest paint may be the hero picture, as long as the
  headline never waits for it.
- **Phones show five mascots in the finale** (the picture shows ten). Kept until someone tests a
  real phone; if ten run smoothly there, phones get ten.
- Still not checked by anyone: a real phone, Safari, Firefox, Lighthouse.

**Phase 4 rulings.**

- **Two small fixes first.** (1) A failure in `lighten()` must leave that mascot unjoined, and
  one failed build job must not stop the jobs after it: `lighten` reads the shared rig's
  internals, and a change in `components/mascots` must not cost the scene. (2) The hero picture
  is `loading="lazy"` although it is the largest paint on desktop. Load it early on wide
  screens without making phones fetch it (a preload with a media query, if the installed Next
  allows it cleanly); if there is no clean way, leave it.
- **Footer scene: no WebGL.** The sky is CSS gradients only, the clouds and hills flat inline
  SVG, the mascots one still made with `capture.js`. The footer sky may be deeper than the
  hero's so the white wordmark reads; body text on it still needs 4.5:1. One micro-animation is
  allowed (clouds drifting), off with reduced motion.
- **The footer is a look gate.** The user gave a reference for it. The report carries footer
  screenshots at phone, tablet and desktop widths.
- **Real-product section:** real screenshots only. If `public/home/shots/editor.png`,
  `deployer.png` and `crm.png` exist when the phase starts, convert and use them (sized `webp`,
  `width` and `height` set). If not, the section is text only and built so pictures drop in.
- **Footer links:** only routes that exist. No social icons until the user gives the URLs.
- **FAQ:** native `details`/`summary` or buttons with `aria-expanded`; every answer checked
  against `docs/brain/features.md`.
- **The report walks the section 7 checklist row by row** for the whole page, including the
  closing input above the phone keyboard.

**Phase 4, reviewed 2026-12-28 (`d0d1362`, PR #157): code accepted. The footer look is the
user's call.**

- Reviewed from the commit, the fresh build and the screenshots; the worker's written report
  did not reach the planner.
- Checked: the footer has no WebGL and only links to routes that exist; the hero picture's
  preload is in the `head` with its media query; Three.js is not in the first load; a failed
  `lighten()` or build job is contained; nothing under 0.875 rem, no `href="#"`, no blur
  filters. FAQ claims spot-checked against `pricebook.py` and the API code (custom domain and
  database on Pro, ORION on Max, two-factor sign-in, encrypted deployment secrets): all hold.
- The real-product section is text only: no screenshots were supplied.

**Phase 5 rulings.**

- **Two look fixes: done in Phase 4b**, see below. (They were the `.section` padding and the
  footer's glow behind the wordmark.)
- **Branch.** If PR #157 is merged when the phase starts, cut `feat/landing-swap` from `main`
  and open a new PR. If not, continue on `feat/landing-light`.
- **Two commits:** the swap, then the removal of old code. The report lists every deleted file
  and the search that showed nothing else imports it.
- **The swap:** `app/page.js` renders the new page and keeps the old page's title, description
  and social-card metadata; `noindex` goes; `app/home-next` is removed along with its
  `skeletonLayouts.js` entry. Search the whole site for links to the old page's anchors
  (`/#…`) and to the early-access modal, and point them at real targets.
- **No other page may change, except pricing.** Before and after screenshots of login,
  templates, gallery and prompt-entry. The pricing page was made light on purpose (see "The
  pricing page, light" below): check it still opens and looks as it does there. Compare the
  others after the `globals.css` clean-up.
- **Measure:** first text on a slow-phone profile, and Lighthouse on a phone profile if it can
  run without adding a dependency. If it cannot, say so.
- **Docs:** `changelog.md`, `features.md`, and in `decisions-and-rules.md` the landing's
  drawing rule (on demand, not a fixed 30 fps). Leave the push-to-main lines alone; the user
  decides those.

**Phase 4b: more atmosphere (asked for by the user on 2026-12-28: the page looked too blank).
Built by the planner at the user's request, not by the worker.**

This widens the gradient rule in section 2: the atmosphere now also sits behind the story, in
the product panels and behind the pricing line. The FAQ and the nav stay on paper.

- **Story: one sky for the hero and the whole story.** The moving sky is no longer the hero's
  alone. It sits behind the scene (`.storySky`, sticky, under the canvas) and changes with the
  story position: the hero's sky, then a glow of two colours round each chapter's island, then
  the hero's sky again in the finale. The two colours are in `chapters.js` (`glow`) and are
  chosen to set the island off, not to match it. `skyStates.js` turns a position into the
  shader's inputs; `sky.js` takes them through `sky.set()`. Same canvas count as before, no
  blur filter, 1/8 size, 30 fps, off when off screen.
- **Fallbacks:** the hero keeps its CSS sky (`Atmosphere.jsx` is now plain CSS). Without the
  moving sky each chapter's picture has its two colours behind it as a still CSS glow.
- **Contrast, measured:** secondary text against the sky is 4.73:1 at the lowest, over every
  story position, every point of the screen and any drift, at desktop, tablet and phone sizes.
  The lowest point is still the hero's orange patch. Orange stays capped at 0.55, now in
  `skyStates.js`.
- **What you will be using** (`Products.jsx`, replaces `RealProduct.jsx`): five numbered
  panels, one open at a time; side by side on wide screens, stacked below 64em. Each has a
  small drawing on a grainy mesh. The drawings are illustrations, not screenshots, and every
  line in them and in the four facts below was checked against `features.md` and
  `pricebook.py`. A real screenshot replaces a drawing by giving that part a `shot`.
- **Grain** is one small SVG tile (`--grain`) laid over a mesh with a blend mode. It is a
  background image, drawn once; it is not a live filter.
- **Deeper colours** (`--deep-*`) exist only for the meshes in the product panels. Text never
  sits on them: it is on white cards or above the mesh.
- **Pricing line:** in a rounded panel with a still pastel mesh.
- **"Powered by Sarvam AI"** badge above the headline, linked to sarvam.ai. The logo is
  `public/home/partners/sarvam.svg`: Sarvam's black wordmark as their site serves it, not
  redrawn. Without that file the badge shows the name in text.
- **Done here, so not part of Phase 5 any more:** `.section` padding is
  `clamp(48px, 8vh, 96px)`, and the footer's pale glows are off the wordmark.
- **Checked:** lint and `next build` pass; Three.js is still not in the first load; screenshots
  at 1440, 820 and 390 px, of every panel, the finale, the footer and the reduced-motion page.
  Not checked: a real phone, Safari, Firefox.

**Phase 4c: a living footer (asked for by the user on 2026-12-28: "make the animated and
interactive and more detailed", with a picture of the footer). Built by the worker. Not yet
reviewed.**

This replaces two Phase 4 rulings: the footer now has a WebGL scene, and more than the clouds
moves.

- **Where:** `components/home/land/`. `Land.jsx` says what stands where, `things.jsx` has the
  drawings (the story's solids, flat), `terrain.js` the hills as curves, `motion.js` what
  answers the pointer, `friends.js` Kit and Bolt.
- **Moves by itself:** clouds, birds, a balloon, a windmill, plants, the little people of the
  last island. The hills grow their village when they are first seen, and the layers shift
  against each other with the scroll.
- **Answers:** the letters rise to the pointer; plants lean when something passes; clouds make
  way, and rain when pressed, and flowers come up; pressing a hill grows something (the last 30
  stay); the dot can be kicked or thrown, rolls down the hill, and hops back to Kit; Kit and
  Bolt watch the pointer or the dot, and jump when pressed; the sun makes it night. The sun, the
  two and the dot are real buttons, so they work from the keyboard and by touch.
- **Kit and Bolt in 3D:** a second, small WebGL canvas, loaded when the footer is near and drawn
  only while it is on screen, at 30 fps when calm. The renderer, light and mascot set-up it
  shares with the story moved from `storyStage.js` to `story/studio.js`, unchanged. Without
  WebGL the two stay a picture.
- **Reduced motion:** the same landscape, still. Only the sun works, without a transition.
- **Cost, measured** on the production build, 1440 px, with the footer in view: the main thread
  is 26% busy at rest (10% before) and 75% under a moving pointer (18% before), at 60 fps. As a
  phone with the processor slowed down four times: 36% at rest (17% before), 3 late frames of
  238 while scrolling. First load: 10 KB more JavaScript and 6 KB more HTML, gzipped; Three.js
  is still not in it.
- **Checked:** lint and `next build` pass; screenshots at 1440, 820 and 390 px, by day and by
  night; the story before and after at 1440 and 390 px. Not checked: a real phone, Safari,
  Firefox.

**The pricing page, light (asked for by the user on 2026-12-28). Built by the planner.**

- **Why it would not open:** the page read `price_inr.month` on each ORION plan. An API server
  older than price book `2026-12-14.1` sends one line of text (`price`) instead, and the whole
  page fell to the error screen. `Sections.jsx` now shows whichever it gets. The local Docker
  API was that older server; rebuild it to get the current prices.
- **Look:** the home page's paper, ink and one accent. Text in the accent colour uses a darker
  orange (`--accent-text`), since brand orange on paper is under 3:1. Buttons are ink pills,
  48 px high. Every colour pair on the page was measured: 4.9:1 at the lowest.
- **No more 75% zoom.** The page was drawn at three quarters size from 600 px up, which made
  its small text 9 px. That is gone; nothing is under 14 px, fields are 16 px and 48 px high,
  and the breakpoints are back to real widths (1100, 860, 599).
- **Mesh:** four soft patches behind the top of the page, each one layer moved with a
  transform (no repaint, no filter), fading into paper. A still mesh with grain behind the
  closing line, and a wash of it on the Pro card.
- **Motion:** transform and opacity only. Tiles lift under the pointer with a shadow layer
  that fades in; buttons rise a pixel and press in; the plans and each section arrive once.
  All of it is off with the system setting or the app's "Reduce motion".
- **Getting around:** a top bar like the home page's, with a menu on small screens; under it
  a bar of the page's nine parts that shows where you are and keeps the billing and currency
  switches in reach on wide screens; a foot with the site's links.
- **Loading:** the page draws its own light placeholder, and the dark route loader is off
  for `/pricing` (`skeletonLayouts.js`), as it is for the home page.
- **Checked:** lint and `next build` pass; screenshots at 1440, 820 and 390 px of every
  section, the request dialog and the open menu. Not checked: paying (it needs a signed-in
  account and the payment provider), a real phone, Safari, Firefox.

**Phase 4d: cards, badge, logo and ORION (asked for by the user on 2026-12-28 and 29). Not
reviewed yet.** Where this goes against section 2 (gradients only as the sky) the user asked for
it: the badge, and the ORION panel.

- **What you will be using:** the panels are now cards that lie on each other's edge, joined into
  one block. Every card has the width of an open one all the time; opening one only slides the
  others sideways (`transform` and `opacity`, nothing else), so nothing is laid out or painted
  again. Before: 284 layouts and 3,000 paints for nine changes; now 8 and 90. The first try was
  slower in Firefox, which draws a moving card's gradients, blended grain and shadow again for
  every frame: so each mesh is one finished picture now (`public/home/mesh`, 23 KB each, loaded
  late) and a card has a border, not a shadow. Firefox without a graphics card: 39 fps, now 58 to
  60. **Keep it so.**
- **Maintenance takes the CRM's place** in the cards, since ORION has a section of its own; the
  small fact "Upkeep" said the same and became "Search".
- **ORION** (`components/home/orion/`): Three.js, loaded when the section is near; one opaque
  canvas, no textures, no lights. It draws only on screen, and with fewer pixels where frames come
  late. Without WebGL, scripts or motion a picture stays (`public/home/orion*.webp`; take new ones
  after changing the scene). The words were checked against `features.md` and `pricebook.py`.
- **The badge** (`Badge.jsx`, `badgeMesh.js`): a small raw WebGL mesh that drifts, is dragged along
  by the pointer and swings back. The wordmark lies on top and is never bent. `shader.js` holds
  what it shares with `sky.js`.
- **The logo** (`Logo.jsx`): the A is always the logo's own mark and IO is always orange; the A's
  dot jumps when the pointer comes and once after the page opens. The footer's big name has the
  mark too; its letters stay white. Pictures: `public/home/brand`.
- **Social icons** take their brand's colour under the pointer. New: Discord (shown, but not a
  link until there is an invite) and e-mail (`CONTACT_EMAIL` in `social.js`).
- **Tab icon:** transparent. `apple-icon.png` keeps its dark ground: iOS paints a transparent one
  black.
- The typed example in the hero's input waits while it is off the screen, and everything in the
  footer really pauses there.

### Phase 5: the new page is the home page; the earlier one is removed

- `app/page.js` draws `components/home/HomePage`. `/home-next` is gone.
- Removed: `components/landing` (38 files), the hooks `useInView`, `useScrollProgress`,
  `useSmoothScroll`, `useViewport`, 13 pictures in `public/assets` that only the earlier page
  named, the "landing" loading skeleton, and 339 rules in `app/globals.css` (2728 lines to
  1365). A rule went only if every selector in it needs a class that the earlier page named
  and that no remaining source file names.
- Kept: `LogoMark` (eight other files import it), moved unchanged to
  `components/common/LogoMark.jsx`. 59 classes in `globals.css` that nothing named even before.
  `public/bg.jpg` (7.9 MB, named by nothing) and the `src/` tree were not this page's and were
  left alone.
- Checked: `next build`; login, signup, templates, gallery and the build page compared with
  screenshots taken before the removal, and they differ only where they animate.

### Footer columns and the company and legal pages

- `/about`, `/contact`, `/terms`, `/privacy`, `/refunds`: text pages in this page's look
  (`components/home/DocPage.jsx`, `doc.module.css`), with the same top bar and the footer
  without its landscape. `Nav` takes `home={false}` there.
- One place for the contact address, the operator's name and the date on the legal pages:
  `components/home/company.js`.
- The legal text states what the code does today (30-day prepaid plans, no automatic charge,
  renewal from 7 days before the end, 3 days' grace, GST, Razorpay, the AI providers, what the
  browser stores, retention). **It is a draft and needs a lawyer's review** (open item 5).
- The sign-up forms' consent line links to Terms and Privacy; the pricing foot links to the
  legal pages.

### Page changes: a line, not a loader

`components/common/NavProgress.jsx` replaced the full-screen mascot loader between pages with a
3px accent line at the top. The page being left stays readable. It appears after 120 ms, on
every route. The loader on a full load or reload (`BootSkeleton`) is unchanged.

### ORION panel: an entrance, and a harsher mesh the pointer bends

- **Entrance** (`orion/Orion.jsx`, `data-enter` in `orion.module.css`): when a fifth of the
  panel is on screen it rises, the sign settles from a little too large, the words follow one
  by one, the cards pop in and the deal's steps fill. `translate`, `scale` and `opacity` only.
  A panel already on screen when the page opens is left alone; without scripts or with reduced
  motion nothing is hidden.
- **Mesh** (`AIR` in `orion/scene.js`): patches with an edge instead of glows, stronger orange,
  coral and lilac, and a coarse grain. The pointer drags the colours and they swing back, and
  they turn round it where it rests, as in the badge (`badgeMesh.js`).
- The still pictures (`public/home/orion*.webp`), shown without WebGL or with reduced motion,
  were taken again from this mesh.

## 11. Open items for the user

1. **Footer links.** Company and legal pages exist now. There is no Blog, Docs or Careers
   page, so the footer does not link to one. Social icons (`components/home/social.js`): X,
   LinkedIn and Instagram with the addresses the earlier home page used, the GitHub
   organisation, and e-mail. Discord waits for an invite link, YouTube for a channel.
2. **Brand colour generator.** The current page has a section that lets a visitor change the
   site's accent colour (`BrandGenerator.js`). The plan drops it from the landing page: on a
   light page an arbitrary accent can break contrast. Say if it should stay.
3. **Screenshots.** The real-product section needs current light-friendly screenshots of the
   editor, deployer and CRM. `public/assets/dashboard-preview.webp` is the only one available.
   Since Phase 4b each product panel shows a drawing; a screenshot can take its place.
4. **Sarvam badge.** Done: the badge above the headline links to sarvam.ai and shows their
   black wordmark, taken unchanged from their own asset host. Still to confirm with the
   startup programme: the wording ("Powered by") and that this use of the logo is what they
   allow.
5. **Legal pages.** Terms, Privacy and Refunds are drafts. They need a lawyer's review, the
   company's registered name and address, a GSTIN if there is one, a named grievance contact,
   and a decision on refunds beyond billing errors. Two things in the product do not match
   them yet: there is no way to delete an account in the app, and the price book's policy text
   says 7 days' grace where the code gives 3.
6. **Contact address.** Every page uses `aakaario_official@aakaario.com`, the address on the
   GitHub organisation. Change it in `components/home/company.js` if another one is wanted.
