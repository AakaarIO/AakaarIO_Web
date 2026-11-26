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

- [x] Readable text sizes; no text below 12 px
- [x] Larger buttons and tap targets (at least 40 px tall on touch)
- [x] Remove decorative gradients
- [x] Tighter, consistent padding
- [x] Press animation on buttons
- [x] Block double submission (buttons disable while saving)
- [x] Friendly error messages instead of raw API errors
- [x] Custom 404 page
- [x] Error-recovery screen with "Try again", instead of a blank page
- [x] Text scales correctly with browser zoom and font size

## Phase 2: speed

- [x] Skeleton loaders instead of spinners
- [x] Instant ("optimistic") updates on create, edit and delete, rolled back if the save fails
- [x] Debounced search inputs; throttled scroll and resize handlers
- [x] Remembered user preferences (view, filters, sidebar, theme), so they are never wiped
- [x] Better caching per page

## Phase 3: power features

- [x] One shared data table for Leads, Deals, Contacts, Companies and Tasks
- [x] Advanced filtering and sorting
- [x] Bulk select and bulk actions (assign, change status, delete)
- [x] Destructive-action protection: confirm, or undo, before anything is deleted
- [x] Keyboard shortcuts (with a `?` help sheet) and keyboard navigation in lists
- [x] Upgraded command palette (`Ctrl/Cmd + K`): jump to any page, record or action
- [x] Persistent sidebar navigation that stays open or closed as the user left it

## Phase 4: first-time experience and mobile

- [x] Helpful empty states with a clear next step, so new users never land on a blank page
- [x] Short onboarding questionnaire (company, team size, what they sell)
- [x] Phone-friendly layouts
- [x] On-screen keyboard never covers the field being typed in
- [x] Autosave on long forms
- [x] Smart form validation: inline, while typing, in plain words

## Rules for every change

- No gradients, glows or decorative blur unless they carry meaning.
- One spacing scale and one type scale, used everywhere.
- Every list has a loading state, an empty state and an error state.
- Every save gives feedback within 100 ms (optimistic update, or a pressed or disabled button).
- Errors say what happened and what to do next, never a raw API message.
