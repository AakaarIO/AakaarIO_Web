# Website UI overhaul plan (part 2)

Goal: bring the same "no AI slop" cleanup to the main AakaarIO website (`UI-Server`): home
page, pricing, login and signup, prompt entry, workspace, editor, gallery, templates,
deployments, settings and admin.

**Starts after the CRM overhaul is complete** (`Orion/docs/CRM_UI_OVERHAUL.md`). Same rules,
same phase-by-phase shipping: merged to `main`, auto-deployed, then checked on the live site.

## Audit (Nov 2026)

| Problem | How widespread |
|---|---|
| Gradients | 65 files |
| Tiny text (8–11 px) | ~120 places in CSS |
| Spinners instead of skeletons | 21 files |
| No custom 404 page | Missing (`app/not-found` doesn't exist) |
| No error-recovery screen | A crash shows a blank or raw error screen |

## Phase 1: home page and marketing pages

The first thing visitors see. Home, pricing, templates and gallery.

- [ ] Remove decorative gradients, glows and blur
- [ ] One type scale; no text below 12 px; real headings
- [ ] Consistent, tighter spacing
- [ ] Clear, specific copy instead of generic AI phrases ("unleash", "revolutionize", "seamless")
- [ ] Real product screenshots instead of abstract decoration
- [ ] Larger buttons and tap targets, with a press animation
- [ ] Fast first load: optimized images, fonts loaded without layout shift

## Phase 2: sign-in and the first visit

- [ ] Login, signup and forgot-password: inline validation in plain words
- [ ] Block double submission on every form
- [ ] Friendly error messages instead of raw API errors
- [ ] Onboarding: a few questions on first sign-in (what they're building, team size)
- [ ] Helpful empty states in workspace, deployments and gallery, so new users never see a blank page
- [ ] Custom 404 page and an error-recovery screen with "Try again"

## Phase 3: the app (prompt, workspace, editor, deployments)

- [ ] Skeleton loaders instead of spinners
- [ ] Instant ("optimistic") updates on rename, delete and settings changes
- [ ] Autosave in the editor and on settings
- [ ] Debounced search; throttled scroll and resize handlers
- [ ] Remembered preferences (theme, layout, last project), never wiped
- [ ] Caching for project and template lists
- [ ] Confirm or undo before anything is deleted
- [ ] Keyboard shortcuts and a command palette (`Ctrl/Cmd + K`)

## Phase 4: mobile

- [ ] Phone-friendly layouts on every page
- [ ] On-screen keyboard never covers the field being typed in
- [ ] Text scales correctly with browser zoom and font size
- [ ] Navigation that works with one thumb

## Rules for every change

Same rules as the CRM plan:

- No gradients, glows or decorative blur unless they carry meaning.
- One spacing scale and one type scale, used everywhere.
- Every list has a loading state, an empty state and an error state.
- Every save gives feedback within 100 ms (optimistic update, or a pressed or disabled button).
- Errors say what happened and what to do next, never a raw API message.
- The website and the CRM should feel like one product: same type, spacing and button styles.
