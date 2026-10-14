# Catalog — Templates & Gallery

Two catalogs share one backend (`API-Server/app/catalog`), and each has its own page:

| | Templates (`UI-Server/app/templates`) | Gallery (`UI-Server/app/gallery`) |
|---|---|---|
| What | Complete starting points for apps and sites | Reusable pieces: components, screens, canvas sections, visual assets |
| Main action | **Use Template**: starts a new Build project from the template | **Copy code**, **Add to project**, **Open in canvas**, **Download**, depending on the asset type |
| Preview | Layout thumbnail (desktop / mobile frames) | Live: code runs in a sandboxed iframe; SVG through `<img>`; canvas sections drawn from the editor's own template |

Nothing in the catalog is invented. Counts come from the actual records. "Popular" and "N× used" come only from real usage events. No ratings, prices or third-party names appear. There is no premium tier yet, so every item is `tier: "free"` and the Premium filter shows an empty state that says so.

## Architecture

```
templates/page.js ─┐                    ┌─ /api/v1/app/catalog (api.py, public browse, rate-limited)
gallery/page.js  ──┼─ lib/catalog.js ──▶│     search · facets · pagination  (service.py)
                   │                    │     favorites · events · recent    (sign-in required)
                   │                    └─ SQLModel tables on the main engine (models.py)
                   │                          catalog_templates · catalog_assets
                   │                          catalog_favorites · catalog_events
                   │
                   ├─ lib/sandbox.js        isolated preview document (allow-scripts, no same-origin)
                   ├─ lib/addToProject.js   compatibility / dependency / conflict checks → project.code
                   └─ editor _hooks/useCanvasInsert.js   'canvasInsert' nav state → insertAtCenter
```

On startup, `install(app)` creates the tables and runs `service.seed()`. Seeding is an upsert from the Python seed files. Unchanged records stay as they are. A changed record is updated and its `version` goes up by one. Seeding runs again on every start, so editing a seed file and restarting the server is how you publish a change.

| File | Holds |
|---|---|
| `seed_templates.py` | `CATEGORIES` (22), `STYLES`, the template records (prompt, pages, features, frameworks, devices, preview kind, badge) |
| `seed_assets.py` | `ASSET_CATEGORIES` (15) and the asset metadata records |
| `assets/_ios.py`, `_components.py`, `_creative.py` | The asset source code (`SOURCES[id]`), one original file per asset |
| `service.py` | Seeding, search and facets, sorting, favorites, events, recent, `actions_for` |
| `api.py` | Routes and the `{error: {code, message}}` error shape |

## API (`/api/v1/app/catalog`)

| Route | Auth | Notes |
|---|---|---|
| `GET /templates` | – | `q, category, style, framework, device, tier, sort, page, page_size (≤60)` |
| `GET /templates/{id}` | – | |
| `GET /assets` | – | Template filters plus `collection, kind`. `source=1` includes each item's code (so a page of cards can preview). `ids=a,b` limits the list to those items (saved view). |
| `GET /assets/{id}` | – | Always includes `source` and `docs` |
| `GET /facets` | – | Category, style and sort lists |
| `GET/POST /favorites`, `DELETE /favorites/{kind}/{id}` | ✓ | Per user. An optional `collection` name groups saves. |
| `POST /events` | ✓ | `action ∈ view · use · copy · add · canvas`. A repeat view of the same item within 10 minutes isn't recorded again. |
| `GET /recent?kind=` | ✓ | Your latest distinct items |

List responses carry `items, total, page, pages, catalog_size, facets`. Each facet is counted over the records that match every *other* active filter, so a count shows what you would get by picking that value.

Sorts:
- `recommended`: editorial badge (Featured > New > Starter), then real use, then newest.
- `newest`.
- `popular`: use, add, copy and canvas events.
- `name`.

## Actions are per asset type

`actions_for(row)` decides which buttons the Gallery shows. The UI never offers an action the asset can't do.

| Kind | Actions |
|---|---|
| `component`, `screen` | preview, save, copy, add, docs |
| `visual` (SVG) | preview, save, copy, download |
| `section` (with `canvas_key`) | preview, save, canvas |

**Use Template.**
1. Shows where the template goes: a new Build project, with an optional name.
2. Warns if Build already has a project open in this tab.
3. Hands the template's prompt to `/prompt-entry` through the `heroPrompt` nav state and records a `use` event.

The template record itself is never modified.

**Add to project** (`lib/addToProject.js`) writes into the Build project's generated code (`project.code.contents`, which the Code workspace restores). Before writing anything it checks four things:
- There is generated code in this tab. If not, the panel says so and offers to start a project.
- The project's `package.json` depends on `react`. If not, the panel explains and nothing is added.
- The component's dependencies are present in `package.json`. Missing ones are listed, and adding them is opt-in.
- The target path is free. If a file is already there, the user chooses to keep it and add the component under a new name (`Name2.jsx`), or to replace that one file, which asks for confirmation.

Nothing else in the project changes. The result names the exact file written.

**Open in canvas** sets the `canvasInsert` nav state to `{key}` and opens `/editor`. The `useCanvasInsert` hook waits for the project's canvas to load, then inserts the section template with that key at the centre of the view. It adds the section to the current page and replaces nothing.

## Previews and isolation

Code assets render inside `<iframe sandbox="allow-scripts">` with no `allow-same-origin`. The code runs in an opaque origin: it can't read the app's cookies, localStorage, tokens or DOM, and can't navigate the parent page.

The preview document loads pinned versions of three libraries from unpkg:
- React 18.3.1 UMD
- Babel standalone 7.25.6
- @tailwindcss/browser 4.0.0

Error text inside the frame is set with `textContent`.

Card previews have two limits:
- They mount only when scrolled into view.
- At most 3 compile at once, so a page of cards doesn't freeze the tab. A guard frees a slot after 6 s even if a frame never loads.

The open detail view never waits behind the cards.

SVG assets are shown through `<img>`, where scripts never run.

## Adding a template or an asset

1. **Template:** add a `T(...)` record in `seed_templates.py`.
   - Use one of the 22 `CATEGORIES`.
   - Write a real build prompt.
   - List the pages and features the generated app actually gets.
   - Pick a thumbnail `preview` kind that `Thumb.jsx` draws.
2. **Asset:**
   - Write the source in the matching `assets/_*.py` file. It must be one self-contained file with `export default function …` and use only React and Tailwind classes. An SVG must be a standalone `<svg>` with no scripts.
   - Add an `A(...)` record in `seed_assets.py` with the same id. Set the category, collection, devices, frameworks, dependencies and short `docs`.
   - Canvas sections need no source. They need `canvas_key` set to an existing `tpl-*` key in `UI-Server/app/editor/_lib/templates.js`.
3. Run `pytest tests/test_catalog.py`. It checks that every component has source and the right actions, that every section's `canvas_key` exists in the editor's templates, and that every category has records.
4. Restart the API server. The seed upserts the change and bumps the record's version.

## Licensing and references

Every template and asset here is original AakaarIO work, licensed as `"AakaarIO original"` (the `license` field). Third-party code, images, icons, fonts and logos are not copied in.

The iOS-style pieces are *inspired by* public iOS patterns: large titles, grouped lists, tab bars and sheets. Apple's public Human Interface Guidelines (https://developer.apple.com/design/human-interface-guidelines/) were used only as design research. These pieces use no Apple assets, SF Symbols, SF Pro or Apple trademarks as product names, and nothing implies affiliation with Apple. The Live Activity pill, the piece closest to a system component, says "Original design, not an Apple component" in the preview itself.

To add third-party material, record it first:
- Fill `license` with the real licence.
- Fill `attribution` with the source and author.

The detail view shows both. Don't add anything whose licence doesn't allow redistribution and modification.

## Not built yet

- **Premium tier and payments:** the field, filter and empty state exist, but there are no paid items and no checkout.
- **Named collections UI:** the API stores a collection name per favorite, but the pages only save and unsave.
- **Moderation and a public listing for community publications** (the Gallery's Showcase): those still live in the browser.
- **An admin UI for catalog entries:** entries are edited through the seed files.
