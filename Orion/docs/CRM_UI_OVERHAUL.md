# CRM UI overhaul plan

Goal: make the ORION CRM (`/crm`) faster and easier for non-technical users, and remove the
patterns that make it look AI-generated ("vibe coded").

Scope: `Orion/apps/web`, all 23 dashboard pages. Each phase ships on its own: merged to
`main`, auto-deployed, then checked on the live site.

## Audit (Nov 2026)

| Problem | How widespread |
|---|---|
| Tiny text (8–10 px) | ~800 places; body text should be 14–16 px |
| Gradients | 17 files |
| Spinners instead of skeletons | 28 files |
| No error page or 404 page | A crash shows a blank or raw error screen |
| Oversized padding | ~80 places |
| Caching | In place: data kept for 1 minute, no refetch on tab switch |
| Command palette | A basic one exists in the header |

## Phase 1: foundations

Improves every page at once.

- [ ] Readable text sizes; no text below 12 px
- [ ] Larger buttons and tap targets (at least 40 px tall on touch)
- [ ] Remove decorative gradients
- [ ] Tighter, consistent padding
- [ ] Press animation on buttons
- [ ] Block double submission (buttons disable while saving)
- [ ] Friendly error messages instead of raw API errors
- [ ] Custom 404 page
- [ ] Error-recovery screen with "Try again", instead of a blank page
- [ ] Text scales correctly with browser zoom and font size

## Phase 2: speed

- [ ] Skeleton loaders instead of spinners
- [ ] Instant ("optimistic") updates on create, edit and delete, rolled back if the save fails
- [ ] Debounced search inputs; throttled scroll and resize handlers
- [ ] Remembered user preferences (view, filters, sidebar, theme), so they are never wiped
- [ ] Better caching per page

## Phase 3: power features

- [ ] One shared data table for Leads, Deals, Contacts, Companies and Tasks
- [ ] Advanced filtering and sorting
- [ ] Bulk select and bulk actions (assign, change status, delete)
- [ ] Destructive-action protection: confirm, or undo, before anything is deleted
- [ ] Keyboard shortcuts (with a `?` help sheet) and keyboard navigation in lists
- [ ] Upgraded command palette (`Ctrl/Cmd + K`): jump to any page, record or action
- [ ] Persistent sidebar navigation that stays open or closed as the user left it

## Phase 4: first-time experience and mobile

- [ ] Helpful empty states with a clear next step, so new users never land on a blank page
- [ ] Short onboarding questionnaire (company, team size, what they sell)
- [ ] Phone-friendly layouts
- [ ] On-screen keyboard never covers the field being typed in
- [ ] Autosave on long forms
- [ ] Smart form validation: inline, while typing, in plain words

## Rules for every change

- No gradients, glows or decorative blur unless they carry meaning.
- One spacing scale and one type scale, used everywhere.
- Every list has a loading state, an empty state and an error state.
- Every save gives feedback within 100 ms (optimistic update, or a pressed or disabled button).
- Errors say what happened and what to do next, never a raw API message.
