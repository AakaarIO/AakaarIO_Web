'use client';

// The editor store (ARCHITECTURE.md §3): the v2 document for every page,
// undo/redo history, and in-flight gesture state, in one zustand store
// created per editor mount.
//
// Phase 1 bridge: the rest of the editor still reads and writes the legacy
// `elements` array of the active page. selectElements() derives that array
// from the document (stable per node, see legacy.pageToLegacy), and
// setElements() reconciles a new array back into the document as minimal
// immer patches — so every existing edit is undoable without touching the
// ~30 places that call setElements().

import { createContext, useContext, useMemo } from 'react';
import { createStore, useStore } from 'zustand';
import { produceWithPatches } from 'immer';
import { createDocument } from '../_engine/schema.js';
import { pageFromLegacy, pageToLegacy, reconcilePage } from '../_engine/legacy.js';
import { moveNodes, resizeNode, addPage, renamePage, deletePage, setPageList } from '../_engine/commands.js';
import { emptyHistory, record, seal, undo as undoHistory, redo as redoHistory } from '../_engine/history.js';
import { settle, solveAutoLayout } from '../_engine/layout.js';
import { mainsOf, syncInstances } from '../_engine/components.js';

const DEFAULT_PAGES = [{ id: 'page-1', name: 'Page 1' }];

// --- derived (memoised on immutable inputs) ----------------------------
const EMPTY = Object.freeze([]);

export const selectActivePage = (s) => s.doc.pages[s.activePageId];

// One array per immutable page object — a selector must return the same
// value until the state changes, or useStore re-renders forever.
const elementsCache = new WeakMap();
export function selectElements(s) {
  const page = selectActivePage(s);
  if (!page) return EMPTY;
  let els = elementsCache.get(page);
  if (!els) {
    els = pageToLegacy(page);
    elementsCache.set(page, els);
  }
  return els;
}

// Every page's elements ({ pageId: element[] }), for thumbnails. Each array
// is the same one selectElements() returns for that page, so a thumbnail
// only re-renders when its own page changed.
const pageElementsCache = new WeakMap();
export function selectPageElements(s) {
  let out = pageElementsCache.get(s.doc.pages);
  if (!out) {
    out = {};
    for (const id of Object.keys(s.doc.pages)) {
      const page = s.doc.pages[id];
      let els = elementsCache.get(page);
      if (!els) {
        els = pageToLegacy(page);
        elementsCache.set(page, els);
      }
      out[id] = els;
    }
    pageElementsCache.set(s.doc.pages, out);
  }
  return out;
}

const pagesCache = new WeakMap();
export function selectPages(s) {
  const hit = pagesCache.get(s.doc.pages);
  if (hit && hit.order === s.doc.pageOrder) return hit.value;
  const value = s.doc.pageOrder.map((id) => ({ id, name: s.doc.pages[id].name }));
  pagesCache.set(s.doc.pages, { order: s.doc.pageOrder, value });
  return value;
}

export const selectPast = (s) => s.history.past;
export const selectVariables = (s) => s.doc.variables || EMPTY_OBJ;
const EMPTY_OBJ = Object.freeze({});
export const selectCanRedo = (s) => s.history.future.length > 0;

// Keep auto layout and constraints consistent after an edit, inside the same
// immer recipe, so the adjustment is part of the edit's undo step. Pages
// without layout or constraints skip the work entirely.
function settlePage(draftPage, before) {
  if (!draftPage) return;
  const nodes = Object.values(draftPage.nodes);
  if (!nodes.some((n) => n.layout?.mode || n.constraints || n.type === 'connector')) return;
  const after = pageToLegacy(draftPage);
  const settled = settle(before, after);
  if (settled !== after) reconcilePage(draftPage, settled);
}

// Instances follow their main components, on every page (a component often
// lives on its own page). Skipped when the document has no components.
let idSeq = 0;
const syncId = (type) => `${type}-${Date.now().toString(36)}s${(idSeq++).toString(36)}`;

function syncComponents(draftDoc, prevDoc) {
  const pageIds = Object.keys(draftDoc.pages);
  if (!pageIds.some((pid) => Object.values(draftDoc.pages[pid].nodes).some((n) => n.component))) return;
  const all = (doc) => pageIds.flatMap((pid) => (doc.pages[pid] ? pageToLegacy(doc.pages[pid]) : []));
  const prevMains = mainsOf(all(prevDoc));
  const nextMains = mainsOf(all(draftDoc));
  for (const pid of pageIds) {
    const page = draftDoc.pages[pid];
    if (!Object.values(page.nodes).some((n) => n.component?.role === 'instance')) continue;
    const els = pageToLegacy(page);
    const synced = syncInstances(els, prevMains, nextMains, syncId);
    if (synced !== els) reconcilePage(page, solveAutoLayout(synced));
  }
}

// --- store ----------------------------------------------------------------
// Editor UI state. `mode` is saved per project; each mode has its own
// chrome theme (Simple is light like Canva, Pro is dark like Affinity).
export const DEFAULT_UI = {
  mode: 'simple',
  themes: { simple: 'light', pro: 'dark' },
  railTab: 'design', // design | elements | text | brand | uploads | ai | layers
  flyoutOpen: false, // side panels start collapsed; a rail tab opens one
  // A contextual panel opened from the context toolbar (Canva shows these in
  // the left panel): null | 'color' | 'textColor' | 'font' | 'effects' | 'animate' | 'position'
  flyoutView: null,
  editingId: null, // element whose text is being edited in place
  variableMode: 'Light', // which mode colour variables show in
  designTab: 'design', // Pro panel: design | prototype | inspect
  presenting: null, // prototype player: null | { frameId }
  pagesOpen: false, // the page thumbnail strip above the footer
  designCollapsed: true, // Pro: the floating Design panel starts folded to its pill
  designWidth: 280, // Pro: Design panel width, drag-resizable 240–480
  arixChat: false, // Arix's chat bar on the canvas (opened by clicking the fox)
};

export const selectTheme = (s) => s.ui.themes[s.ui.mode];

export function createEditorStore(initial = {}) {
  // DOM nodes of rendered elements, for gestures that move them directly
  // (outside React) until the gesture ends. Not reactive state.
  const nodeRegistry = new Map();

  return createStore((set, get) => {
    // Run a recipe against the document and record it, keeping the active
    // page valid if the recipe removed it.
    const commit = (label, recipe, { coalesce = true, recordHistory = true } = {}) => {
      const { doc, history, activePageId } = get();
      const before = selectElements(get());
      const [next, patches, inverse] = produceWithPatches(doc, (d) => {
        recipe(d);
        settlePage(d.pages[activePageId], before);
        syncComponents(d, doc);
      });
      if (!patches.length) return false;
      set({
        doc: next,
        history: recordHistory ? record(history, { label, patches, inverse, coalesce }) : history,
        ...validActivePage(next, get().activePageId),
      });
      return true;
    };

    const validActivePage = (doc, activePageId) =>
      doc.pages[activePageId] ? {} : { activePageId: doc.pageOrder[0] };

    const travel = (fn) => {
      const { doc, history, activePageId } = get();
      const out = fn(doc, history);
      if (!out) return false;
      const pageId = out.entry?.pageId && out.doc.pages[out.entry.pageId] ? out.entry.pageId : activePageId;
      set({ doc: out.doc, history: out.history, activePageId: pageId, ...validActivePage(out.doc, pageId) });
      return !!out.entry;
    };

    return {
      doc: createDocument(DEFAULT_PAGES),
      activePageId: DEFAULT_PAGES[0].id,
      history: emptyHistory(),
      // { kind: 'move', ids: Set, dx, dy, guides } | { kind: 'resize', id, rect } | null
      transient: null,
      nodeRegistry,

      // Selection and viewport (single selection sets both fields; a
      // multi-selection leaves selectedElementId null).
      selectedElementId: null,
      selectedElementIds: [],
      pan: initial.pan || { x: 0, y: 0 },
      zoom: 1,
      ui: { ...DEFAULT_UI, ...(initial.ui || {}) },
      setUI: (patch) => set((st) => ({ ui: { ...st.ui, ...(typeof patch === 'function' ? patch(st.ui) : patch) } })),
      select: (ids) => set({ selectedElementIds: ids, selectedElementId: ids.length === 1 ? ids[0] : null }),

      commit,

      // Legacy bridge: replace the active page's elements (value or updater).
      setElements: (next, opts) => {
        const prev = selectElements(get());
        const value = typeof next === 'function' ? next(prev) : next;
        if (value === prev) return;
        const pageId = get().activePageId;
        commit('Edit', (d) => reconcilePage(d.pages[pageId], value), opts);
      },

      // Load content that isn't a user edit (a saved project, a plan, AI
      // generation on open, a collaborator's canvas): no history entry.
      loadElements: (elements, { resetHistory = true } = {}) => {
        get().setElements(elements, { recordHistory: false });
        if (resetHistory) set({ history: emptyHistory() });
      },

      // --- colour variables (undoable; part of the document) ---
      setVariable: (id, patch) =>
        commit('Variable', (d) => {
          d.variables ||= {};
          if (patch === null) delete d.variables[id];
          else d.variables[id] = { ...(d.variables[id] || { name: 'Colour', values: {} }), ...patch };
        }),
      setVariableMode: (variableMode) => set((st) => ({ ui: { ...st.ui, variableMode } })),

      // Load a whole multi-page canvas. Pages not in pageElements keep their
      // current content; the active page takes `elements` when given.
      loadCanvas: ({ pages, activePageId, pageElements, elements, variables, variableMode }, { resetHistory = true } = {}) => {
        const { doc } = get();
        if (variableMode) get().setVariableMode(variableMode);
        const [next] = produceWithPatches(doc, (d) => {
          if (variables && typeof variables === 'object') d.variables = variables;
          if (Array.isArray(pages) && pages.length) setPageList(d, pages);
          for (const [pid, els] of Object.entries(pageElements || {})) {
            if (d.pages[pid]) Object.assign(d.pages[pid], pageFromLegacy(els));
          }
        });
        const active = activePageId && next.pages[activePageId] ? activePageId : get().activePageId;
        set({ doc: next, activePageId: active, ...validActivePage(next, active) });
        if (Array.isArray(elements)) get().setElements(elements, { recordHistory: false });
        if (resetHistory) set({ history: emptyHistory() });
      },

      // Every page's elements, for saving and collaboration payloads.
      getPageElements: () => {
        const { doc } = get();
        return Object.fromEntries(doc.pageOrder.map((id) => [id, pageToLegacy(doc.pages[id])]));
      },

      // --- pages ---
      setActivePageId: (id) => {
        if (get().doc.pages[id]) set({ activePageId: id });
      },
      setPages: (next) => {
        const value = typeof next === 'function' ? next(selectPages(get())) : next;
        commit('Pages', (d) => setPageList(d, value), { coalesce: false });
      },
      addPage: () => {
        const id = `page-${Date.now()}`;
        const name = `Page ${get().doc.pageOrder.length + 1}`;
        commit('Add page', (d) => addPage(d, id, name), { coalesce: false });
        set({ activePageId: id });
        return id;
      },
      renamePage: (id, name) => commit('Rename page', (d) => renamePage(d, id, name)),
      deletePage: (id) => commit('Delete page', (d) => deletePage(d, id), { coalesce: false }),

      // --- native commands (used by canvas gestures) ---
      moveNodes: (ids, dx, dy) => {
        const pageId = get().activePageId;
        commit('Move', (d) => moveNodes(d.pages[pageId], ids, dx, dy), { coalesce: false });
      },
      resizeNode: (id, rect) => {
        const pageId = get().activePageId;
        commit('Resize', (d) => resizeNode(d.pages[pageId], id, rect), { coalesce: false });
      },

      // --- history ---
      undo: () => travel(undoHistory),
      redo: () => travel(redoHistory),
      sealHistory: () => set({ history: seal(get().history) }),

      setTransient: (transient) => set({ transient }),
    };
  });
}

// --- React access ----------------------------------------------------------
export const EditorStoreContext = createContext(null);

export function useEditorStoreApi() {
  const store = useContext(EditorStoreContext);
  if (!store) throw new Error('useEditorStore must be used inside <EditorStoreContext.Provider>');
  return store;
}

export function useEditorStore(selector) {
  return useStore(useEditorStoreApi(), selector);
}

// useState-compatible access to a top-level store field: [value, setter],
// where the setter takes a value or an updater function.
export function useStoreState(store, key) {
  const value = useStore(store, (s) => s[key]);
  const setValue = useMemo(
    () => (next) => store.setState((s) => ({ [key]: typeof next === 'function' ? next(s[key]) : next })),
    [store, key],
  );
  return [value, setValue];
}
