# Decisions and rules

**Links:** → [Features](features.md), [Deploy and operations](deploy-and-ops.md) · used by → [Agent workflow](agent-workflow.md)

## Rules for everyone (people and AI agents)

- **Commits:** plain messages, no `Co-Authored-By` lines.
- **Secrets:** live keys never go in md files, git, chat or email; only in the server `.env` or a secrets manager.
- **Pushing:** push to `main` when a phase or plan is complete; it then goes live automatically.
- **Scope:** do exactly what was asked. No extra changes, no "improvements" nobody requested.
- **Verify in code, not only screenshots;** run `npx next build` before pushing website changes.
- **Never bulk-replace font sizes or CSS values** with scripts; it produced giant headings once.

## Design decisions

| Decision | Why |
|---|---|
| Static export for the website | One gateway serves files; no Node server in production |
| Page switches via React `<ViewTransition>` (layout.js + app-ui.css) | Header and background stay still; only content fades. Rebuilding the header each page felt laggy |
| Loader only after 450 ms, no line/bar loaders | Fast pages just fade; the mascot shows only when waiting is real |
| One cursor (target cursor from `54d3d13`) on all app pages | The user's chosen look |
| Hover/active = orange outlined pill (like the top menu) | Consistent across pages; no underline indicators |
| CSS vars with fallbacks, e.g. `var(--accent-rgb, 255, 107, 0)` | Some pages didn't define them, causing white outlines |
| Landing performance: 30 fps canvases, no blur filters, no SVG spin | Scrolling lagged |
| ORION uses `html { zoom: 0.85 }` | Density; cursor positions divide by the zoom |
