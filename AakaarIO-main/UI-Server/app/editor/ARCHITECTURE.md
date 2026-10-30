# Canvas.io Studio — UI/UX Revamp Architecture

> Status: proposal · Scope: `/editor` (Canvas.io) in UI-Server, plus the supporting
> endpoints in API-Server · Date: 2026-10-08

The goal is one editor that feels like **Canva** to a first-time user (big
friendly panels, a floating toolbar above whatever you select, templates
everywhere) and opens up into **Affinity**-style depth when you want it
(a tools column, docked inspector panels, exact numbers). Its features take
their cue from **Figma**: auto layout, components, variables, connectors,
prototyping. We build them natively with easy controls on top. There is no Figma
account connection or file import (section 5).

We borrow interaction patterns, not branding. No Canva, Affinity or Figma names,
logos or visual identity appear in the product.

---

## 1. Where we are today

| Area | Today (`app/editor/page.js`, ~4,100 lines) | Problem it causes |
|---|---|---|
| File structure | Editor, CanvasElement, PropertiesPanel (~700 lines), LivePreview, library, chat, export: all in one file | Hard to change one part without breaking another; slow to review |
| Element model | 5 types (`container`, `text`, `button`, `input`, `logo`); look stored as a **Tailwind class string** in `style` | Panels have to regex classes back into numbers (see the `rounded-*` parsing); features like auto layout, variables and components have nowhere to live |
| Geometry | `x, y, width, height` only; `parentId` and `groupId` for hierarchy | No rotation, constraints or auto layout; moving a frame updates every child one by one |
| Interaction | Each element is its own framer-motion `drag` node; resize listens on `window` per element | Gets slow as element count grows; drag and resize logic is copied per element |
| History | Whole-array snapshots in `history` | Memory grows quickly; no redo; no grouping of one drag into one step |
| AI | `POST /generate` returns a full element array that replaces or merges the canvas | User can't preview, scope the change to a selection, or reject it |
| Collaboration | `canvas_sync.py`: last write wins on the **whole canvas** | Two people editing different elements overwrite each other |
| Layout | Tabs on the left (`chat` / `library` / `layers`); properties panel floats over the right side | A beginner and a power user see the same dense panel |

What's worth keeping: the plan → canvas bootstrap (`lib/canvasFromPlan.js`),
pages, effects/texture/animation presets, presence cursors (`usePresence.js`),
Live Preview / Responsive Compare, and the Code handoff (`CodeHandoff.jsx`,
`canvasScreens`).

---

## 2. UX model: Simple by default, Pro on demand

There is one editor with two densities, and the user switches between them with
one toggle in the top bar (shortcut: `Tab`-hold peeks Pro, `⇧Tab` toggles).
The document is the same in both modes. Only the chrome changes.

The mode is **saved per project** (`document.ui.mode`, synced with the project
like everything else). New projects start in Simple. A project opened from a
share link uses the mode its owner saved until the viewer switches it, and a
viewer's switch is stored in their own local overrides rather than in the shared
document.

| | **Simple** (Canva-like, default) | **Pro** (Figma-like; was Affinity-like until 2026-10-09) |
|---|---|---|
| Main way to edit | Floating **context toolbar** above the selection | Docked **Inspector** panels on the right |
| Tools | Implicit: click to select, double-click to edit text, drag in from the left panel | **Tools column** on the left: Move, Frame, Rect, Ellipse, Line, Pen, Text, Image, Hand, Zoom, Comment |
| Numbers | Sliders and presets ("Rounded", "Soft shadow") | Exact X/Y/W/H/rotation, per-corner radius, constraints, auto layout |
| Layers | Opened from the left panel when needed | Always-on Layers panel |
| AI | "Magic" button in the context toolbar plus the prompt bar | Same, plus an AI panel in the Inspector |

### 2.1 Screen layout

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ TopBar: ☰ File · ↶ ↷ · Project name ▾ · [Simple|Pro] · ●● peers · Preview ·  │
│         Share · Continue to Code →                                           │
├────┬──────────────┬──────────────────────────────────────────┬───────────────┤
│Rail│ Flyout panel │                                          │ Inspector     │
│    │ (320px)      │        ┌─ Context toolbar ─────────┐     │ (Pro only,    │
│ ⌂  │              │        │ Font ▾ 16 ▾ B I  ■ ◐ ✨ ⋯ │     │  280px)       │
│ ▦  │ Templates /  │        └───────────────────────────┘     │ ─ Transform   │
│ T  │ Elements /   │              ┌──────────────┐            │ ─ Layout      │
│ ◆  │ Text /       │              │  selection   │            │ ─ Fill/Stroke │
│ ⇪  │ Brand /      │              └──────────────┘            │ ─ Typography  │
│ F  │ Uploads /    │                                          │ ─ Effects     │
│ ✦  │ Apps / AI /  │           infinite canvas                │ ─ Constraints │
│ ≡  │ Layers       │                                          │ ─ Prototype   │
│    │              │                                          │ ─ Export      │
├────┴──────────────┴──────────────────────────────────────────┴───────────────┤
│ Page strip: [Page 1][Page 2][+]       ·  Ask AI…  (⌘K)   ·   − 100% + ⤢      │
└──────────────────────────────────────────────────────────────────────────────┘
```

In Pro mode the Tools column (36px) sits between the Rail and the canvas, and the
Layers panel is pinned at the top of the Flyout.

### 2.2 Left rail sections (Canva-style)

| Section | Contents | Source |
|---|---|---|
| **Templates** | Whole screens and pages (landing, dashboard, auth, pricing) | Our library (section 5.2) plus Blueprint.io plan screens |
| **Elements** | Shapes, lines, **connectors**, stickies, sections, icons, illustrations, UI components (nav, card, form, footer…), charts, frames and device mockups | Our library (section 5.2) |
| **Text** | Heading / subheading / body presets, font pairings, text effects | Brand kit plus defaults |
| **Brand** | Colours, fonts, logo, the user's own components | Brand kit (section 4.4) |
| **Uploads** | Images, SVGs, videos the user added | Asset store |
| **Apps** | Stock photos, icons, fonts, charts, QR codes | Built-in content apps (section 5.3) |
| **AI** | Generate a screen, a section or an image; chat history (today's `chat` tab) | `/design/*` endpoints |
| **Layers** | Tree with lock, hide, rename, reorder by drag (today's `layers` tab) | Scene graph |

Every panel has a search bar at the top and lets you drag items onto the canvas
or click to insert at the centre of the viewport.

### 2.3 Context toolbar (the beginner's main tool)

The toolbar floats 12px above the selection's bounding box (or below it if
there's no room) and shows the controls that make sense for what's selected:

| Selection | Controls |
|---|---|
| Text | Font, size, colour, B/I/U, align, list, spacing, effects, **Magic Write** |
| Shape / frame | Fill, border, corner radius, shadow, **Magic: restyle** |
| Image | Replace, crop, filters, remove background, mask, **Magic: edit** |
| Component instance | Variant picker, detach, go to main component |
| Multiple items | Align, distribute, group, tidy up, **Make auto layout** |
| Always | Position ▾ (layer order and alignment), Animate, Lock, Duplicate, Delete, ⋯ |

One registry (`toolbar/registry.js`) maps a node type to its toolbar items. The
Inspector reads the same property descriptors, so the toolbar and Inspector
always agree on what can be edited.

### 2.4 Inspector (the pro's main tool)

These are docked, collapsible panels in the spirit of Affinity's Studio. Each
panel is a pure function of `(selection, nodes) → UI` and dispatches commands. It
never mutates state directly. For mixed selections a field shows "Mixed" and
writes to every selected node.

### 2.5 Canvas interactions

- One pointer handler on the viewport: select, marquee, drag, resize, rotate and
  pan all run through `engine/interaction.js`. There are no per-element drag
  listeners.
- Selection handles, smart guides, distance labels and peer selections are drawn
  on a single **overlay SVG** above the content, scaled by `1/zoom`.
- Smart guides snap to edges, centres, equal spacing and the pixel grid. Hold `⌘`
  to turn snapping off.
- Text is edited in place with `contentEditable` on double-click. `Esc` commits.
- Shortcuts follow common design-tool conventions (V, F, R, O, T, H, ⌘G, ⌘⇧G,
  ⌘D, ⌘], ⌘[, ⇧A for auto layout, ⌘K for AI).

---

## 3. Front-end code structure

We split the editor the same way `/code` was split into `_components` and `_lib`.

```
app/editor/
  page.js                     # thin: loads project, mounts <Studio/>
  ARCHITECTURE.md
  _store/
    index.js                  # zustand store, built from slices below
    documentSlice.js          # nodes, pages, components, styles (the scene graph)
    selectionSlice.js         # selected ids, hover id, editing-text id
    viewportSlice.js          # pan, zoom, mode (simple|pro), open panels
    historySlice.js           # undo/redo stacks of patches
    collabSlice.js            # peers, pending ops, connection state
  _engine/
    schema.js                 # node types + defaults + validators (section 4)
    commands.js               # every mutation is a named command → patches
    interaction.js            # pointer state machine (idle/drag/resize/rotate/marquee/pan)
    hitTest.js                # rbush spatial index for marquee + hover
    snapping.js               # smart guides
    layout.js                 # auto-layout solver (flex semantics)
    connectors.js             # connector routing (straight/elbow/curved)
    prototype.js              # interactions → preview player + Code routes
    legacy.js                 # old element[] ⇄ node migration
    toTailwind.js             # node → Tailwind JSX/HTML (export + Code handoff)
  _components/
    Studio.jsx                # grid shell: TopBar / Rail / Flyout / Canvas / Inspector / Footer
    TopBar.jsx
    Rail.jsx, Flyout.jsx
    panels/                   # TemplatesPanel, ElementsPanel, TextPanel, BrandPanel,
                              # UploadsPanel, AppsPanel, AIPanel, LayersPanel
    canvas/
      Viewport.jsx            # pan/zoom transform + pointer capture
      NodeView.jsx            # memoised renderer per node id
      Overlay.jsx             # selection, handles, guides, peer cursors
      TextEditor.jsx
    toolbar/
      ContextToolbar.jsx
      registry.js
    inspector/
      Inspector.jsx, TransformPanel.jsx, LayoutPanel.jsx, FillStrokePanel.jsx,
      TypographyPanel.jsx, EffectsPanel.jsx (← today's EffectsSection),
      AnimatePanel.jsx (← AnimateSection), ConstraintsPanel.jsx, ExportPanel.jsx
    tools/ToolsColumn.jsx
    ai/PromptBar.jsx, AIPreviewLayer.jsx
    LivePreview.jsx, ResponsiveCompare.jsx   # moved out of page.js unchanged
    CodeHandoff.jsx, usePresence.js           # existing
  _lib/
    apps.js                   # content-app registry (section 5.3)
    assets.js, fonts.js, shortcuts.js
```

**New dependencies:** `zustand` (state), `immer` (patches for undo/redo and
collab ops), `rbush` (spatial index). framer-motion stays for panel transitions
only. GSAP stays for element animation presets.

**Rendering choice: stay on the DOM.** What we export is HTML/Tailwind, text has
to be real, editable text, and the effects we already have are CSS. A WebGL
canvas (Pixi/Konva) would mean building a second renderer just to match the
export. The DOM handles thousands of nodes if we:
1. use one CSS transform on the viewport (pan/zoom), not on each node;
2. subscribe each `NodeView` to its own node (`useStore(s => s.nodes[id])`) and
   wrap it in `React.memo`;
3. keep drag/resize **transient**: move a CSS transform during the gesture, then
   commit one command on pointer-up;
4. skip rendering top-level frames that are off-screen (`content-visibility` and
   viewport culling).

---

## 4. Document model (the scene graph)

Every design source has to land on this model: AI output, library templates,
legacy elements and Blueprint plans. Its structure follows Figma's node model
(frames, auto layout, components, variables), because that model is what makes
those features possible.

### 4.1 Shape

```js
// document
{
  version: 2,
  pageOrder: [pageId],
  // nodes are kept per page: ids are only unique within a page
  pages: { [pageId]: { id, name, order: [nodeId], nodes: { [id]: Node } } },
  components: { [id]: { nodeId, name, variantProps } },
  styles: { colors: {}, text: {}, effects: {} },   // shared/brand styles
  variables: { [id]: { name, type: 'color'|'number'|'string', valuesByMode: {} } },
  modes: ['light', 'dark'],
  ui: { mode: 'simple'|'pro' },    // saved per project (section 2)
  assets: { [id]: { url, kind, width, height } },
}

// Node: common fields
{
  id, type, name, parentId, childIds: [],
  x, y, width, height, rotation: 0,
  visible: true, locked: false, opacity: 1, blendMode: 'normal',
  constraints: { h: 'left'|'right'|'center'|'stretch'|'scale', v: ... },
  sizing: { h: 'fixed'|'hug'|'fill', v: 'fixed'|'hug'|'fill' },  // inside auto layout
  // paint & effects (arrays, like Figma)
  fills:   [{ type: 'solid'|'linear'|'radial'|'image', color, stops, assetId, opacity, styleId }],
  strokes: [{ color, width, align: 'inside'|'center'|'outside', dash }],
  effects: [{ type: 'drop-shadow'|'inner-shadow'|'layer-blur'|'backdrop-blur', x, y, blur, spread, color }],
  cornerRadius: 0 | [tl, tr, br, bl],
  texture: 'none'|'dots'|...,      // our extra, from today's TEXTURES
  animation: { preset, trigger, duration, delay, loop },  // today's ANIM_PRESETS
  interactions: [{ trigger: 'click'|'hover'|'delay', action: 'navigate'|'overlay'|'scroll'|'back'|'url', targetId, transition, duration }],
  bindings: { 'fills.0.color': 'var_id', ... },  // fields bound to variables
  meta: { source: 'ai'|'template'|'user'|'legacy', libraryItemId?, screen? },
  className: '',                   // escape hatch: raw Tailwind, applied last
}
```

| `type` | Extra fields |
|---|---|
| `frame` | `layout: { mode: 'none'|'row'|'column', gap, padding:[t,r,b,l], align, justify, wrap }`, `clip` |
| `group` | none (bounds come from its children) |
| `rect`, `ellipse`, `line` | none |
| `vector` | `svg` path data (from the pen tool, icons or uploaded SVG) |
| `connector` | `from: { nodeId, anchor }`, `to: { nodeId, anchor }` (or a free point), `route: 'straight'|'elbow'|'curved'`, `startCap`, `endCap`, `label` |
| `section` | `title`, `fill` (a canvas region for grouping screens) |
| `sticky` | `characters`, `color`, `author` |
| `text` | `characters`, `textStyle: { fontFamily, fontWeight, fontSize, lineHeight, letterSpacing, align, case, decoration }`, `autoResize: 'none'|'height'|'width'` |
| `image` | `assetId`, `fit: 'fill'|'fit'|'crop'`, `crop` |
| `instance` | `componentId`, `overrides` |
| `widget` | `kind: 'button'|'input'|'logo'|'chart'|'icon'`, `props`: semantic UI parts we still need for code generation |

Children of a frame use coordinates **relative to the parent**, so moving a frame
is one write. The current model uses absolute coordinates and moves every child.

### 4.2 Commands, history, undo

Every edit is a command (`moveNodes`, `resizeNode`, `setFill`, `insertTemplate`,
`applyAIOps`…). The store runs it with immer `produceWithPatches`, pushes
`{ patches, inversePatches, label }` onto the history stack, and sends the
patches to collaborators. A single drag or slider scrub merges into one history
entry. That gives us real undo **and redo**, a history entry no bigger than the
change, and a single code path shared by local edits, remote edits and AI edits.

### 4.3 Legacy migration (`_engine/legacy.js`)

`legacyToNodes(elements[])` converts today's elements:
- `container` → `frame`; `text` → `text`; `button`/`input`/`logo` → `widget`;
- absolute → parent-relative coordinates using `parentId`;
- `groupId` → a new `group` node;
- known Tailwind classes (`bg-*`, `rounded-*`, `border*`, `text-*`, `font-*`,
  `shadow-*`, `p-*`) → structured fills/strokes/radius/textStyle via a lookup
  table. Anything we can't parse stays in `className` so nothing looks different;
- `effects` / `customGradient` / `animation` → `effects[]` / `fills[]` / `animation`.

This runs on load for saved projects, `canvasFromPlan` output and the current AI
endpoint's output, so all three keep working on day one. `canvasFromPlan` and
the AI prompt then get updated to emit v2 nodes directly (phase 3).

### 4.4 Brand kit

`styles` in the document, plus a per-user kit stored server-side: colours, text
styles, logo assets, and favourite components. The Brand panel edits it, AI
prompts get it as context, and its colours become variables, so switching a
brand or light/dark mode restyles the whole design.

---

## 5. Figma-style features, built in

We **don't connect to or import from Figma.** We rebuild the Figma features
people find easy, as our own, inside this editor. Each one has a simple version
for Simple mode (one click, chips, sliders) and the full controls in Pro mode.

### 5.1 Feature set

| Feature | Simple mode (easy GUI) | Pro mode | Model (section 4) |
|---|---|---|---|
| **Auto layout** | "Stack" button in the context toolbar (row/column), a gap slider, and padding handles you drag on the canvas | Layout panel: direction, gap, padding per side, align/justify grid, wrap, and **hug / fill / fixed** sizing per child | `frame.layout`, `node.sizing` |
| **Components & variants** | "Make reusable" in the ⋯ menu; variant chips (e.g. Primary / Ghost) in the toolbar; edit one and every copy updates | Component properties (text, boolean, swap instance), overrides, reset, detach, "go to main" | `components`, `instance` |
| **Styles & variables** | Brand panel: click a colour or text style to apply it; light/dark switch | Colour, text and effect styles; variables with **modes** (light/dark, brand A/B), bound to any field | `styles`, `variables` |
| **Constraints & resizing** | Pin widget (click edges to pin); resize the frame to see it react | Left/right/centre/stretch/scale per axis, min/max width | `constraints` |
| **Connectors** (FigJam-style) | Hover a shape, drag from one of its four **+** dots to another shape; the line stays attached and reroutes when shapes move; double-click to add a label | Straight / elbow / curved, arrowheads at each end, stroke style, anchor points | `connector` |
| **Prototype connections** | "Link to…" in the toolbar → pick a screen; ▶ Preview runs it | Drag a link from any element to a frame: trigger (click, hover, after delay), action (navigate, overlay, scroll to, back, open URL), transition (instant, dissolve, slide, **smart animate**) | `node.interactions` |
| **Sections, stickies, comments** | Sticky notes and sections in the Elements panel; comment pins in the canvas | Same, plus resolve, filter and @mention | `section`, `sticky`, comments table |
| **Smart selection & multi-edit** | Tidy up, "select similar", swap order by dragging the spacing handle | Selection colours (recolour everything that uses a colour), "select matching layers", resize to fit | commands only |
| **Inspect (Dev Mode-like)** | Hidden | Inspect tab: Tailwind/CSS for the selection, spacing redlines on `Alt`-hover, export assets | `toTailwind.js` |
| **Version history** | "Restore earlier version" in File | Named versions, compare, restore | snapshots of the op log |
| **Quick actions** | `⌘/` search for any command | Same | reuse `/code`'s `CommandPalette.jsx` |

**Connector routing.** `_engine/connectors.js` turns a connector's `from` / `to`
(node id + anchor) into a path every time either end moves: a straight line,
an orthogonal elbow route that avoids the two end shapes, or a cubic curve. The
path is drawn as SVG inside `NodeView`. Connectors are also what Blueprint
sitemaps and user flows are drawn with, so `canvasFromPlan` can link screens
together.

**Prototype → Code.** `node.interactions` are exported too: navigate actions
become routes and links in the Code handoff, and overlays become modal
components. Live Preview becomes the prototype player.

### 5.2 Element library (`library_item` table)

The Templates and Elements panels are filled from **our own library**, designed
in-house in this editor:

```
id, kind (template|element|icon|illustration|component|mockup|sticky),
category, tags[], name, thumbnail_url,
payload (v2 nodes JSON), source ('aakaar'|'user'), owner_id (null = public),
created_at
```

- `GET /api/v1/library?kind=&q=&cursor=` serves the panels (paged, searchable).
- Team members with an admin flag get a **Publish to library** action on any
  selection. It saves the nodes as a `library_item` and renders a thumbnail
  server-side.
- Users get the same action for **their own** components ("My components" in the
  Brand panel).
- Seed data: today's `LIBRARY_COMPONENTS`, the screen themes in
  `lib/canvasFromPlan.js`, and new kits the team builds (nav bars, heroes,
  pricing, forms, dashboards, device mockups).
- Icons come from `lucide-react` (already installed) and are inserted as
  `vector` nodes.

### 5.3 Built-in content apps (Canva-style)

These are small panels inside the Elements and Uploads sections, all proxied
through API-Server so no keys reach the browser:

| App | What it adds |
|---|---|
| Icons | Searchable Lucide set, recolourable |
| Stock photos | Unsplash/Pexels search, inserted as image fills (with the required attribution) |
| Fonts | Google Fonts picker with pairings |
| Charts | Bar/line/pie `widget` from a small table editor |
| QR code, emoji, shapes | Generated locally |

Each app is a module with `{ id, name, icon, Panel, search(q) }`, registered
in `_lib/apps.js`, so adding another one doesn't touch the shell.

## 6. AI layer

The current approach (AI returns a whole element array) becomes **AI returns
operations**:

```json
{ "message": "Made the hero darker and added a CTA",
  "ops": [
    { "op": "update", "id": "n_42", "set": { "fills": [{ "type": "solid", "color": "#0A0A0B" }] } },
    { "op": "insert", "parentId": "n_40", "index": 3, "node": { "type": "widget", "kind": "button", "...": "..." } },
    { "op": "delete", "id": "n_57" }
  ] }
```

- **Scope:** the request sends the selection's subtree (or the current page's
  frames if nothing is selected), the brand kit, and the page's design system
  (`design_systems/*.md`), not the whole canvas.
- **Preview first:** ops are applied to a ghost copy drawn by
  `AIPreviewLayer`. The user clicks **Keep** (runs `applyAIOps` as one undoable
  command), **Try again**, or **Discard**.
- **Validation:** ops are checked against `_engine/schema.js` on the client and a
  matching Pydantic model in `app/forms/design.py` on the server, so a malformed
  response gets one structured retry. This replaces the current string-stripping
  of code fences in `generate_ui`.
- **Streaming:** reuse the `generate-ui/stream` pattern so ops show up as they
  arrive.
- **Entry points:** the ⌘K prompt bar, the AI rail panel, and **Magic** in the
  context toolbar. Magic actions are canned prompts per node type: rewrite,
  shorten, translate, restyle to brand, generate three variants, make
  responsive, generate an image, remove background.

New and updated endpoints: `POST /design/edit` (ops, streamed),
`POST /design/variants`, `POST /design/image`. `/generate` and `/generate-ui`
stay until `canvasFromPlan` and PromptEntry move to v2.

---

## 7. Collaboration

We keep `canvas_sync.py`'s room model and WebSocket, but change what goes over
it:

1. **Phase 2:** send **patches** (from section 4.2) instead of the whole canvas.
   The server keeps a per-node version and resolves conflicts as
   last-write-wins **per property** instead of per canvas, persists an op log,
   and snapshots it to `CanvasRoom` every N ops. Two people editing different
   elements stop overwriting each other.
2. **Later, if we need offline editing or heavy concurrency:** swap the
   transport for Yjs (`y-websocket`-compatible endpoint). The flat `nodes` map
   maps directly onto a `Y.Map`, so the store API doesn't change.

Presence (cursors, selections, peer colours) stays as it is today.

---

## 8. Export and Code handoff

Tailwind is no longer what we store. It's what we generate. `_engine/toTailwind.js`
compiles nodes to JSX/HTML:
- `frame` with `layout` → `flex` / `flex-col`, `gap-*`, `p-*`, `items-*`,
  `justify-*`; without layout → `relative` with `absolute` children;
- fills/strokes/radius/effects/textStyle → the closest Tailwind utility, or an
  arbitrary value (`bg-[#0A0A0B]`, `rounded-[14px]`);
- `className` is appended last;
- `widget` nodes emit semantic elements (`<button>`, `<input>`, `<img>`).

`canvasScreens()` and `CodeHandoff` read the new nodes (top-level frames are
screens), so **Continue to Code** keeps working. The ZIP export in `page.js`
moves into `ExportPanel` and gains PNG/SVG/PDF per frame (via
`html-to-image` for raster output).

---

## 9. Visual design of the editor chrome

- Use the **Dark Dev-Tool** theme (`design-kit/08-THEME-DARK-DEVTOOL.md`):
  Geist, near-black surfaces, 1px borders with an inset top highlight, and the
  orange accent only for primary actions and selection.
- Selection colour: accent orange for a single selection, violet for groups and
  instances (today's purple), and each peer's own colour for theirs.
- Panels: 8px radius, 12px padding, 11px uppercase section labels, 28px controls.
  Motion runs 150–250ms, following `design-kit/03-MOTION-SYSTEM.md`.
- Simple mode uses bigger thumbnails and fewer controls. Pro mode uses denser
  rows. Both use the same tokens.
- Check the editor against `design-kit/07-QUALITY-CHECKLIST.md`, especially
  keyboard access for every rail panel and toolbar control.

---

## 10. Delivery plan

| Phase | Deliverable | Done when |
|---|---|---|
| **0. Split** (≈1 wk) | Move LivePreview, ResponsiveCompare, PropertiesPanel sections, library and chat out of `page.js` into `_components/` with no behaviour change | `page.js` < 600 lines; app behaves identically |
| **1. Engine** (≈2 wk) | zustand store, v2 schema, `legacy.js`, commands plus undo/redo, single-handler `Viewport` + `Overlay`, snapping, `toTailwind.js` | Legacy projects open and look identical; drag 1,000 nodes at 60fps; ⌘Z/⌘⇧Z work |
| **2. Shell** (≈2 wk) | TopBar, Rail + Flyout panels, Context toolbar, page strip, Simple mode end to end; patch-based sync | A new user can build a landing page from a template without opening the Inspector |
| **3. Pro** (≈2 wk) | Figma-style right-hand Design panel (replaces the interim Properties panel), Inspector sections, auto layout, constraints (components/instances moved to phase 4); `canvasFromPlan` emits v2 | Every property is editable by number; plan screens use auto layout |
| **4. Figma-style features** (≈3 wk) | Connectors, prototype connections + preview player, variables with modes, sections/stickies/comments, Inspect tab; `library_item` + Publish to library + in-house kits; content apps | Connectors stay attached while shapes move; a 3-screen prototype clicks through in Preview and exports as routes; at least 150 library items |
| **5. AI ops** (≈2 wk) | `/design/edit` ops, preview layer, Magic actions, brand-aware prompts | AI edits are scoped, previewable and undoable in one step |
| **6. Polish** | Smart animate, version compare, Yjs if needed, raster/PDF export | — |

Phases 4 and 5 can run in parallel once phase 1 has landed the schema.

**Phase 0 status (2026-10-09): done.** `page.js` went from 4,119 to 586 lines.
The code moved verbatim into `_components/` (16 view components), `_hooks/`
(10 hooks: element ops, pages, collaboration, project canvas, shortcuts,
gestures, pointer, AI chat, export) and `_lib/` (effects, library seed,
screens, styles). The only ordering change: the keyboard-shortcut effect now
registers after the other effects, which has no observable effect because it
only adds window listeners. `_hooks/` is a stepping stone. In phase 1 its
state moves into `_store/` and its mutations become `_engine/commands.js`.

**Phase 1 status (2026-10-09): done, with a compatibility bridge.**

- **Engine** (`_engine/`, pure functions, `npm run test:editor`, 43 tests):
  `schema.js`, `legacy.js` (lossless legacy ⇄ v2; every Blueprint, library
  and fallback fixture round-trips byte-for-byte), `tree.js`, `commands.js`,
  `history.js` (immer patches, 1 s coalescing, redo), `hitTest.js` (rbush),
  `snapping.js`, `toTailwind.js`, `interaction.js` (move/resize gestures).
- **Store** (`_store/editorStore.js`): one zustand store per editor mount
  holds the v2 document for every page plus history. Existing code keeps
  using `elements` / `setElements`: the bridge reconciles each write into
  minimal patches, so every edit (AI, Properties panel, shortcuts, context
  menu) is undoable. Loads (saved project, plan, collaborator canvas) are not
  undo steps.
- **Canvas**: `NodeView` (memoised, no framer-motion drag), `Overlay`
  (handles, W×H, smart guides) and a single gesture module. Dragging moves
  the whole multi-selection, Shift-click toggles selection, Ctrl/⌘ while
  dragging disables snapping, and Ctrl+Shift+Z / Ctrl+Y redo.
- **Export**: the ZIP keeps its three files and adds `screens/<Frame>.jsx`
  from `toTailwind`.
- **Verified** in headless Chromium against a build of the previous commit:
  the loaded Blueprint canvas is pixel-identical (only the bottom toolbar
  changed, because of the new Redo button). Drag, undo, redo, resize, frame
  drag with children, snapping guides and panning all work with no console
  errors. Dragging a frame with 999 children: before 5.9 fps (p95 383 ms),
  after a median 16.7 ms frame (p95 33 ms, ~42 fps average) in software
  rendering. A GPU browser hasn't been measured.

Deliberately left for later phases, so that nothing visible changed:
- Saved projects and collaboration payloads stay in the legacy format. The
  v2 document is built on load. Phase 2 sends patches over the wire and can
  persist v2.
- `className` keeps the raw Tailwind string. Parsing it into structured
  fills, strokes and radius lands with the phase 3 Inspector, which is what
  edits those fields.
- Groups stay as `groupId` on nodes rather than `group` nodes. Children are
  derived from `parentId`, and nodes render flat in the legacy paint order
  (`page.order`), because nesting would let frames clip their children.
- Selection, pan and zoom are still React state in `page.js`. They move
  into the store with the phase 2 shell.


**Phase 2 status (2026-10-09): the UI shell is done; patch-based sync is not started.**

Direction change: the shell copies **Canva's** layout and interactions, and
the tools and site features come from **Figma** (Tools, Pages, Layers,
breakpoint frames), not Affinity. Pro mode is Figma-style with a dark theme
by default.

- **Layout** (`_components/studio/`): gradient top bar (Home · File · Resize ·
  Editing ▾ (Simple / Pro) · undo/redo · saved · editable title · people ·
  Preview · Continue to Code · Share). Icon rail (Templates · Elements · Text ·
  Brand · Uploads · Tools · Pages · Layers · Magic AI) with a 360px flyout
  and a collapse tab. Context toolbar above the canvas. Floating quick
  actions (Magic · Lock · Duplicate · Delete · ⋯). Footer (Notes · zoom
  slider · % menu · Pages strip · n / N · grid view · full screen · help).
- **Panels**: Templates (your plan's screens, sections, blank frames),
  Elements (shapes, buttons and forms, frames, sections; click or drag onto
  the canvas), Text (heading, subheading and body, plus font pairings), Brand
  kit (logo, colours, fonts; saved per project), Uploads (images, drop
  anywhere), Tools (Move, Hand, Frame, Rectangle, Ellipse, Text), Pages
  (thumbnails), Layers (tree), Magic AI (chat). Contextual panels: Colour,
  Text colour, Font, Effects (shadow presets), Animate, Position (arrange,
  align, X/Y/W/H).
- **Canvas**: in-place text editing (double-click, or the Text tool), drawing
  tools, drag-and-drop from panels and from the desktop, image elements,
  and drag-to-select on empty canvas by default.
- **Styles from the toolbar** are stored as an inline `css` object on the
  element, not as Tailwind classes. Tailwind only generates CSS for classes
  it finds in source files, so classes made at runtime would render
  unstyled. That probably also affects arbitrary classes in today's AI
  output. `css` is rendered by the canvas, Live Preview, Responsive view
  and both exports.
- **State**: mode, theme, rail tab, flyout view, text editing, selection,
  pan and zoom are in the store. Mode, title, brand kit and notes are saved
  per project; the theme is a per-browser preference.
- **Verified** in headless Chromium: panels, inserting, the colour panel,
  drawing, typing in place, undo/redo, page strip, adding a page and Pro
  mode all work with no console errors. 49 unit tests pass.
- **Not done yet:** patch-based collaboration sync (needs `canvas_sync.py`
  changes). Uploads live in the design as data URLs until asset storage
  (phase 4). The Pro design panel is still the old Properties panel; phase 3
  replaces it with a Figma-style Design panel.

**Phase 3 status (2026-10-09): done, with components moved to phase 4.**

- **Layout engine** (`_engine/layout.js`, pure functions, tested):
  - Auto layout: row or column, gap, padding, start / centre / end /
    space-between, cross-axis alignment or stretch. Frames can hug their
    content; children can be fixed or fill. Nested frames are solved
    deepest first. Dragging a child past a sibling reorders it.
  - Constraints on resize: left, right, left & right, centre, scale (and the
    same vertically). Children without constraints keep the old behaviour.
  - Shift+A wraps a selection in an auto-layout frame, guessing direction
    and gap.
  - The store runs `settle()` inside every edit's immer recipe, so layout
    adjustments are part of the edit's undo step. Pages without layout or
    constraints skip it.
- **Model**: `layout`, `sizing`, `constraints` and visibility (`hidden`)
  are first-class v2 node fields and round-trip exactly.
- **Pro mode (Figma UI3 inside the Canva shell)**: Layers open on the
  left, a floating tool dock (Move, Hand, Frame, Rectangle, Ellipse, Text),
  and the right-hand **Design panel**:
  - Alignment and distribute
  - Frame preset, X/Y (relative to the frame), W/H, clip content
  - Auto layout: direction, gap, space between, 3×3 alignment, padding
    per side, hug or fixed
  - Resizing (fixed or fill) for auto-layout children
  - Constraints widget and selects for other children
  - Layer: blend, opacity, show/hide, corner radius with independent
    corners
  - Text: font, weight, size, line height, letter spacing, alignment, colour
  - Fill, stroke, drop shadow and layer blur
  - Raw Tailwind classes
  - "Copy as React + Tailwind"

  The old floating Properties panel is gone.
- **Export**: auto-layout frames become flexbox (`flex`, `gap`, `padding`,
  `justify-content`, `align-items`); fill children get `flex: 1 1 0` or
  stretch. Hidden layers are left out.
- **Fix**: a selected frame is no longer lifted above its own children
  (an existing z-index boost that hid them).
- **Verified** in headless Chromium: Pro mode, drawing a frame and children,
  Shift+A, gap and direction edits from the Design panel (positions match
  the expected arithmetic), undo, the constraints UI on Blueprint children,
  no console errors. 61 unit tests pass.
- **Not in this phase**: components and variants (moved to phase 4 with
  the other Figma features), rotation, Blueprint screens emitted as
  auto-layout frames (they're absolute; Shift+A converts any group), and
  patch-based sync (still pending from phase 2).

**Phase 4 status (2026-10-09): editor features done; the server-backed parts are not started.**

- **Components and variants** (`_engine/components.js`):
  - Ctrl+Alt+K (or ⋯ → Create component) makes the selection a main
    component. Several elements are wrapped in a plain frame first.
  - Instances keep `ref`s to the main's parts. Editing the main updates
    every instance, **on every page**, inside the same undo step. A value an
    instance changed itself is an override and is kept.
  - Parts added to or removed from the main appear in or disappear from
    every instance.
  - Variants are mains in the same set: "Add variant", and swapping the
    variant on an instance.
  - Go to main, Reset, Detach. Ctrl+D on a main makes an instance.
  - "Your components" in the Elements panel (click or drag).
- **Connectors** (`_engine/connectors.js`):
  - The X tool (or Tools → Connector) draws from shape to shape. Each end
    attaches to the element under it (the side is chosen automatically) or
    stays a free point.
  - Elbow, straight or curved routes; arrow or dot ends; colour, width,
    dashed, label.
  - Lines follow shapes live while they're dragged. Ends whose shape is
    deleted become free points.
  - Left out of the UI code export.
- **Prototype**:
  - "Link to a frame" in the Simple toolbar; in Pro, the Prototype tab
    (click or hover → navigate to a frame, with instant, dissolve or slide)
    plus a "Flow starting point".
  - Blue noodles on the canvas.
  - **Present** in the top bar opens the player: real-size frames,
    clickable hotspots, transitions, back, a frame list, and Esc. It's a
    focused modal dialog.
  - Exported screens navigate with `window.location.hash = '#/Screen'`.
- **Colour variables with Light/Dark modes**:
  - Stored in the document (undoable), saved with the project and synced
    with collaborators.
  - Brand panel: create, rename, set a value per mode, apply, switch mode.
    The Colour panel lists variables; the Design panel shows a "◈ name" chip
    with a detach option.
  - Elements use `var(--cv-id)`, and the editor root defines the current
    mode's values, so switching mode restyles the whole design.
  - Export: `tokens.css` (`:root` plus `[data-mode="Dark"]`), also inlined
    into `index.html`.
- **Inspect tab** (Dev Mode-style): CSS properties and React + Tailwind for
  the selection, with copy buttons.
- **Whiteboard**: sticky notes in four colours and titled sections in the
  Elements panel.
- **Verified** in headless Chromium: component recolour propagates to its
  instance; connector drawn with X; Present from Vehicles → click the
  linked button → Dashboard; a variable applied, then Light/Dark switches
  the colour and back. No console errors. 70 unit tests pass.
  - The run caught one real bug: the player didn't close on a real Esc
    while focus stayed on the button behind it. It now takes focus like a
    proper dialog.
- **Not done in phase 4**, all needing API-Server work:
  - the server-side component library ("Publish to library",
    `library_item`);
  - content apps (stock photos, icons proxy);
  - threaded comments;
  - patch-based collaboration sync (from phase 2).

  Also not done: smart animate, and connector endpoint handles for
  re-attaching an existing line (delete and redraw for now).

---

## 11. Risks and open questions

1. **Scope:** the Figma-style feature list is large. Phase 4 ships connectors,
   prototype links and variables first, because they're the most visible. The
   rest can follow in later releases.
2. **Stock photo licences:** Unsplash and Pexels require attribution and
   hotlinking rules. Keep their attribution on the image node and show it in
   the export.
3. **Fonts:** we only offer Google Fonts, so exports don't depend on paid fonts.
   Uploading custom fonts is a later feature.
4. **Tailwind round trip:** deep absolute positioning and rotation export as
   less idiomatic code. Auto layout gives the cleanest output, so "Stack" /
   "Make auto layout" should be prominent.
5. **Smart animate** (matching layers by name across screens) is the hardest
   prototype feature. It's planned for phase 6, and earlier phases fall back to
   dissolve.

Decisions made (2026-10-08): the Simple/Pro mode is **saved per project**, and
there is **no Figma connection or import**. Figma's features are rebuilt
natively instead.
