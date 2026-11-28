# Agent workflow

**Links:** → [Decisions and rules](decisions-and-rules.md), [Open items](open-items.md)

How AI agents work on this repo.

## Roles

- **Planner (Claude Code, main pane):** plans, splits work, reviews every change in code, builds, commits and pushes.
- **Builders (Claude Code in Herdr panes):** implement one clear task each and report back.
  More agents is not automatically faster; keep tasks small and non-overlapping.

## Herdr layout (workspace `AakaarIO`)

| Tab | Panes |
|---|---|
| agent-plan | planner, `claude-builder`, `claude-builder2`, a shell |
| localhost | `npx next dev -p 3000` for previewing before going live |
| lazygit | git UI |

Useful commands: `herdr agent prompt <name> '<task>'`, `herdr agent read <name>`,
`herdr agent wait <name>`, `herdr pane run <pane> '<cmd>'`.

## Loop

1. Planner writes a precise task (files, what not to touch).
2. Builder implements; the user previews on localhost.
3. Planner reviews the diff, scans for oversized values, runs `npx next build`.
4. Commit (no co-author), push `main` when the phase is complete → auto-deploy → check live.
5. Update [Changelog](changelog.md), [Features](features.md) and [Open items](open-items.md).

## Lessons

- Restart the dev server after any package install.
- A builder near its context limit stops following instructions: `/clear` and re-task it.
- Overlays during page switches made it feel slower; let the browser transition instead.
