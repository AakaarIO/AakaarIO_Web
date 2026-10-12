// arixTools.js — runs the editor tools Arix calls.
//
// The server returns `actions: [{ tool, args }]` (allow-listed and validated
// in API-Server/app/core/frontend_gen/arix_tools.py — keep the two in sync).
// Each one runs through the editor's real actions, in order, exactly as if
// the user had clicked it.
//
// Why `getActions()` and a frame between steps: actions like align, reorder
// and duplicate work on the CURRENT selection, captured when the editor last
// rendered. After `select(ids)` we wait for React to re-render, then read the
// actions again — otherwise "select these, then align left" would align
// whatever was selected before.

import { TEMPLATE_CATEGORIES } from '../../../_lib/templates';
import { SHAPES, UI_ITEMS } from '../../../_lib/insert';
import { MORE_SHAPES, LINES, GRADIENTS, UI_CONTROLS } from '../../../_lib/elements';
import { checkDesign, applyDesignFixes, summarize } from '../../../_lib/designQA';

const SECTION_TEMPLATES = new Map(
  TEMPLATE_CATEGORIES.filter((c) => c.kind === 'sections').flatMap((c) => c.items.map((t) => [t.key, t])),
);
// Single elements and small components Arix can insert by key.
const KIT = new Map(
  [
    ...SHAPES.map((s) => ({ ...s, key: `shape-${s.key}` })),
    ...MORE_SHAPES,
    ...LINES,
    ...GRADIENTS,
    ...UI_CONTROLS,
    ...UI_ITEMS.map((u) => ({ ...u, key: `ui-${u.key}` })),
    ...TEMPLATE_CATEGORIES.filter((c) => c.kind === 'components').flatMap((c) => c.items),
  ]
    .filter((i) => i.key)
    .map((i) => [i.key, i]),
);

// What Arix may insert with `insertElement` (sent to the server as `kit`).
export function kitCatalog() {
  return [...KIT.values()].map((i) => ({ key: i.key, name: i.name }));
}

const PANEL_TAB = { templates: 'design', elements: 'elements', text: 'text', brand: 'brand', uploads: 'uploads', tools: 'tools', pages: 'pages', layers: 'layers' };
const ALIGN_LABEL = { left: 'left', right: 'right', 'center-h': 'to the centre', top: 'to the top', bottom: 'to the bottom', 'center-v': 'to the middle' };
const ORDER_LABEL = { front: 'to the front', back: 'to the back', forward: 'forward', backward: 'backward' };

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
const items = (n) => `${n} item${n === 1 ? '' : 's'}`;

// Select ids, wait for the editor to re-render, return fresh actions.
async function withSelection(getActions, ids) {
  getActions().select(ids);
  await nextFrame();
  return getActions();
}

// The elements a design check covers: the given ids and everything inside
// them, or the whole current page.
function inScope(all, ids) {
  if (!ids?.length) return all;
  const wanted = new Set(ids);
  let grew = true;
  while (grew) {
    grew = false;
    for (const el of all) {
      if (el.parentId && wanted.has(el.parentId) && !wanted.has(el.id)) {
        wanted.add(el.id);
        grew = true;
      }
    }
  }
  return all.filter((el) => wanted.has(el.id));
}

const RUNNERS = {
  async select(get, { ids }) {
    get().select(ids);
    return `Selected ${items(ids.length)}`;
  },
  async align(get, { ids, to }) {
    (await withSelection(get, ids)).alignTo(to);
    return `Aligned ${items(ids.length)} ${ALIGN_LABEL[to] || to}`;
  },
  async reorder(get, { ids, to }) {
    (await withSelection(get, ids)).reorder(to);
    return `Moved ${items(ids.length)} ${ORDER_LABEL[to] || to}`;
  },
  async group(get, { ids }) {
    get().groupElements(ids);
    return `Grouped ${items(ids.length)}`;
  },
  async ungroup(get, { ids }) {
    get().ungroupElements(ids);
    return 'Ungrouped';
  },
  async duplicate(get, { ids }) {
    (await withSelection(get, ids)).duplicateSelection();
    return `Duplicated ${items(ids.length)}`;
  },
  async delete(get, { ids }) {
    (await withSelection(get, ids)).deleteSelection();
    return `Deleted ${items(ids.length)}`;
  },
  async autoLayout(get, { ids }) {
    (await withSelection(get, ids)).addAutoLayout();
    return 'Added auto layout';
  },
  async insertTemplate(get, { key }) {
    const tpl = SECTION_TEMPLATES.get(key);
    if (!tpl) throw new Error(`no template ${key}`);
    get().insertAtCenter(tpl);
    return `Inserted ${tpl.name}`;
  },
  async insertElement(get, { key }) {
    const item = KIT.get(key);
    if (!item) throw new Error(`no element ${key}`);
    get().insertAtCenter(item);
    return `Inserted ${item.name}`;
  },
  async addPage(get, { name }) {
    get().addPage();
    if (name) {
      await nextFrame();
      const a = get();
      a.renamePage(a.activePageId, name);
    }
    return `Added page${name ? ` “${name}”` : ''}`;
  },
  async switchPage(get, { name }) {
    const a = get();
    const page = a.pages.find((p) => p.name.toLowerCase() === name.toLowerCase()) || a.pages.find((p) => p.name.toLowerCase().includes(name.toLowerCase()));
    if (!page) throw new Error(`no page ${name}`);
    a.switchPage(page.id);
    return `Opened page “${page.name}”`;
  },
  async renamePage(get, { name }) {
    const a = get();
    a.renamePage(a.activePageId, name);
    return `Renamed page to “${name}”`;
  },
  async zoom(get, { to }) {
    if (to === 'fit') get().fitToScreen();
    else get().zoomTo(to);
    return to === 'fit' ? 'Zoomed to fit' : `Zoomed to ${Math.round(to * 100)}%`;
  },
  async theme(get, { to }) {
    if (get().theme !== to) get().toggleTheme();
    return `Switched to ${to} theme`;
  },
  async mode(get, { to }) {
    get().setMode(to);
    return `Switched to ${to === 'pro' ? 'Pro' : 'Simple'} mode`;
  },
  async openPanel(get, { panel }) {
    get().setUI({ railTab: PANEL_TAB[panel] || panel, flyoutOpen: true, flyoutView: null });
    return `Opened ${panel}`;
  },
  async closePanels(get) {
    get().setUI({ flyoutOpen: false });
    return 'Closed panels';
  },
  async setTool(get, { name }) {
    get().setActiveTool(name);
    return `Picked the ${name} tool`;
  },
  async present(get) {
    const a = get();
    const frame = a.frames.find((f) => f.flowStart) || a.frames[0];
    if (!frame) throw new Error('no frames to present');
    a.setUI({ presenting: { frameId: frame.id } });
    return 'Started the prototype';
  },
  async preview(get) {
    get().setShowLivePreview(true);
    return 'Opened live preview';
  },
  async responsive(get) {
    get().setShowResponsive(true);
    return 'Opened responsive view';
  },
  async exportCode(get) {
    get().handleExportCode();
    return 'Exported code';
  },
  // Design check — computed from the design data (positions, sizes, colours,
  // text), not from rendered pixels; the label says "design check" for that reason.
  async reviewDesign(get, { ids }) {
    const all = get().elements || [];
    const issues = checkDesign(inScope(all, ids), all);
    const ids2 = issues.map((i) => i.id).filter(Boolean);
    if (ids2.length) get().select([...new Set(ids2)].slice(0, 50));
    return { label: summarize(issues), detail: issues.map((i) => i.message).slice(0, 8) };
  },
  async fixDesign(get, { ids }, ctx) {
    if (!ctx?.setElements) throw new Error('fixDesign needs the canvas');
    let result = null;
    ctx.saveToHistory?.();
    ctx.setElements((prev) => {
      const issues = checkDesign(inScope(prev, ids), prev);
      const { elements, fixed } = applyDesignFixes(prev, issues);
      const scopeIds = new Set(inScope(elements, ids).map((e) => e.id));
      const left = checkDesign(elements.filter((e) => scopeIds.has(e.id)), elements);
      result = { fixed, left };
      return fixed ? elements : prev;
    });
    await nextFrame();
    const { fixed = 0, left = [] } = result || {};
    return {
      label: `Design check: fixed ${fixed} issue${fixed === 1 ? '' : 's'}${left.length ? ` — ${left.length} need${left.length === 1 ? 's' : ''} a designer’s call` : ''}`,
      detail: left.map((i) => i.message).slice(0, 8),
    };
  },
  async undo(get) {
    get().undo();
    return 'Undid the last change';
  },
  async redo(get) {
    get().redo();
    return 'Redid the change';
  },
};

/**
 * Run Arix's tool calls in order. Returns one entry per call:
 * { label, ok, detail? } — shown in the chat as what Arix did. `ctx` gives
 * the tools that edit elements directly ({ setElements, saveToHistory }).
 */
export async function runTools(actions, getActions, ctx) {
  const done = [];
  for (const call of actions || []) {
    const run = RUNNERS[call?.tool];
    if (!run) continue; // not a tool this editor knows — skip it
    try {
      const out = await run(getActions, call.args || {}, ctx);
      done.push(typeof out === 'string' ? { label: out, ok: true } : { ...out, ok: true });
    } catch (err) {
      console.warn('[arix] tool failed:', call.tool, err);
      done.push({ label: `Couldn’t ${call.tool.replace(/([A-Z])/g, ' $1').toLowerCase()}`, ok: false });
    }
    await nextFrame();
  }
  return done;
}
