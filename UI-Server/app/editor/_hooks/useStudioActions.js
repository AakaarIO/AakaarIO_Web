import { useEffect, useMemo, useState } from 'react';
import { useStore } from 'zustand';
import { saveProject, ensureProjectId } from '@/lib/project';
import { setDraft } from '@/lib/sitehost';
import { generateExportFiles } from '../_lib/exportFiles';
import { variablesCss } from '../_lib/variables';
import { selectPageElements, selectCanRedo, selectActivePage, selectVariables } from '../_store/editorStore';
import { wrapInAutoLayout, DEFAULT_LAYOUT } from '../_engine/layout';
import { makeConnector } from '../_engine/connectors';
import { mainsOf, instantiate, makeMain, swapVariant, detach } from '../_engine/components';
import { nodeToJsx } from '../_engine/toTailwind';
import { materialize, duplicate, newId, FRAMES, SHAPES, TEXT_STYLES, imageItem } from '../_lib/insert';
import { fileToImage, fitSize } from '../_lib/images';
import { loadFontsFor } from '../_lib/fonts';
import { boundsOf } from '../_components/canvas/MiniCanvas';

const THEME_KEY = 'canvasio:themes';

const rgbToHex = (c) => {
  const m = String(c || '').match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?/);
  if (!m) return c;
  if (m[4] !== undefined && Number(m[4]) === 0) return 'transparent';
  return `#${[m[1], m[2], m[3]].map((v) => Number(v).toString(16).padStart(2, '0')).join('')}`;
};

const TEXTUAL = new Set(['text', 'logo', 'input']);

function defaultBrand(plan) {
  const colors = (plan?.design?.colors || []).map((c) => c.hex).filter(Boolean);
  return {
    logoText: plan?.name || '',
    colors: colors.length ? colors.slice(0, 8) : ['#ff6b00', '#111113', '#ffffff', '#f4f5f7'],
    fonts: { heading: 'Space Grotesk', body: 'Inter' },
  };
}

/**
 * Everything the editor chrome can read and do (see studio/actions.js).
 * `ctx` is the bag of state and handlers page.js already has.
 */
export function useStudioActions(ctx) {
  const {
    store, router, project, setProject, projectChecked, canvasRef,
    elements, setElements, selectedElementId, selectedElementIds, setSelectedElementId, setSelectedElementIds, selectWithGroup,
    updateElement, updateElements, deleteElement, deleteElements, bringToFrontMultiple, sendToBackMultiple, alignElements, groupElements, ungroupElements,
    pan, setPan, zoom, setZoom, history, undo, redo,
    activeTool, setActiveTool, dragSelectEnabled, setDragSelectEnabled,
    pages, activePageId, switchPage, addPage, renamePage, deletePage,
    messages, input, setInput, handleSendMessage, isTyping, scrollRef,
    presence, setPlanOpen, setShowLivePreview, setShowResponsive, showOnlyDisplay, setShowOnlyDisplay, setShowShareModal,
    handleExportCode, prepareDeployment, continueToCode,
  } = ctx;

  const ui = useStore(store, (s) => s.ui);
  const canRedo = useStore(store, selectCanRedo);
  const pageElements = useStore(store, selectPageElements);
  const setUI = store.getState().setUI;
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [uploads, setUploads] = useState([]);
  const [notes, setNotes] = useState({});

  // --- per-project settings: mode, title, brand kit, notes -----------------
  useEffect(() => {
    if (!projectChecked) return;
    if (project?.ui?.mode) setUI({ mode: project.ui.mode });
    if (project?.notes) setNotes(project.notes);
    try {
      const themes = JSON.parse(localStorage.getItem(THEME_KEY) || 'null');
      if (themes?.simple && themes?.pro) setUI({ themes });
    } catch {
      /* no stored preference */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectChecked]);

  const persist = (patch) => {
    saveProject(patch);
    setProject((p) => ({ ...(p || {}), ...patch }));
  };

  // Notes are saved a moment after typing stops (the project holds the whole canvas).
  useEffect(() => {
    if (!projectChecked) return undefined;
    const t = setTimeout(() => {
      if (JSON.stringify(notes) !== JSON.stringify(project?.notes || {})) persist({ notes });
    }, 500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notes]);

  const brand = useMemo(() => project?.brand || defaultBrand(project?.plan), [project?.brand, project?.plan]);

  // --- selection -----------------------------------------------------------
  const selectedIds = selectedElementIds.length ? selectedElementIds : selectedElementId ? [selectedElementId] : [];
  const selection = useMemo(() => elements.filter((el) => selectedIds.includes(el.id)), [elements, selectedIds]);
  const select = (ids) => {
    setSelectedElementIds(ids);
    setSelectedElementId(ids.length === 1 ? ids[0] : null);
  };

  const computedStyle = (id) => {
    const node = store.getState().nodeRegistry.get(id)?.querySelector('[data-anim-id]');
    return node ? getComputedStyle(node) : null;
  };

  const updateSelection = (patch) => {
    if (!selectedIds.length) return;
    updateElements(selectedIds, typeof patch === 'function' ? patch : () => patch, false);
  };

  // Merge into each selected element's inline `css`; undefined removes a key.
  const applyCss = (patch) =>
    updateSelection((el) => {
      const css = { ...(el.css || {}) };
      for (const [k, v] of Object.entries(patch)) {
        if (v === undefined) delete css[k];
        else css[k] = v;
      }
      return { css };
    });

  const applyColor = (color, target = 'auto') =>
    updateSelection((el) => {
      const key = target === 'text' || (target === 'auto' && TEXTUAL.has(el.type)) ? 'color' : 'background';
      return { css: { ...(el.css || {}), [key]: color } };
    });

  const currentColor = (target) => {
    const el = selection[0];
    if (!el) return '#000000';
    if (target === 'text') return rgbToHex(el.css?.color ?? computedStyle(el.id)?.color);
    if (el.css?.background) return el.css.background;
    const cs = computedStyle(el.id);
    if (cs?.backgroundImage && cs.backgroundImage !== 'none') return cs.backgroundImage;
    return rgbToHex(cs?.backgroundColor) || 'transparent';
  };

  // --- viewport --------------------------------------------------------------
  const viewportSize = () => {
    const r = canvasRef.current?.getBoundingClientRect();
    return r ? { w: r.width, h: r.height, left: r.left, top: r.top } : { w: 1000, h: 700, left: 0, top: 0 };
  };
  const screenToWorld = (clientX, clientY) => {
    const v = viewportSize();
    return { x: (clientX - v.left - pan.x) / zoom, y: (clientY - v.top - pan.y) / zoom };
  };
  // The part of the canvas not covered by the floating chrome (top nav,
  // context bar, rail, flyout, quick-tools bar — each tagged with
  // data-chrome-edge), in canvas-local pixels. The canvas runs underneath
  // that chrome, so centring on the raw canvas rect would put fitted or
  // newly inserted content partly behind the rail/flyout.
  const visibleArea = () => {
    const v = viewportSize();
    let left = 0;
    let top = 0;
    let bottom = 0;
    let right = 0;
    const root = canvasRef.current?.closest('main');
    root?.querySelectorAll('[data-chrome-edge]').forEach((n) => {
      const r = n.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const edge = n.getAttribute('data-chrome-edge');
      if (edge === 'left') left = Math.max(left, r.right - v.left);
      else if (edge === 'top') top = Math.max(top, r.bottom - v.top);
      else if (edge === 'bottom') bottom = Math.max(bottom, v.top + v.h - r.top);
      else if (edge === 'right') right = Math.max(right, v.left + v.w - r.left);
    });
    // Never let the chrome claim the whole viewport (e.g. the flyout open on
    // a phone overlays most of the canvas) — keep a usable area.
    left = Math.min(left, Math.max(0, v.w - 200));
    right = Math.min(right, Math.max(0, v.w - left - 200));
    top = Math.min(top, Math.max(0, v.h - 200));
    bottom = Math.min(bottom, Math.max(0, v.h - top - 120));
    return { x: left, y: top, w: Math.max(1, v.w - left - right), h: Math.max(1, v.h - top - bottom) };
  };
  const viewportCenter = () => {
    const a = visibleArea();
    return { x: (a.x + a.w / 2 - pan.x) / zoom, y: (a.y + a.h / 2 - pan.y) / zoom };
  };
  const zoomTo = (z) => {
    const nz = Math.min(5, Math.max(0.1, z));
    const a = visibleArea();
    const c = { x: a.x + a.w / 2, y: a.y + a.h / 2 };
    const world = { x: (c.x - pan.x) / zoom, y: (c.y - pan.y) / zoom };
    setZoom(nz);
    setPan({ x: c.x - world.x * nz, y: c.y - world.y * nz });
  };
  const fitToScreen = () => {
    const b = boundsOf(elements);
    if (!b) return;
    const a = visibleArea();
    const nz = Math.min(2, Math.max(0.1, Math.min((a.w - 80) / b.width, (a.h - 80) / b.height)));
    setZoom(nz);
    setPan({ x: a.x + a.w / 2 - (b.x + b.width / 2) * nz, y: a.y + a.h / 2 - (b.y + b.height / 2) * nz });
  };

  // --- inserting -------------------------------------------------------------
  const insertAt = (item, at, { corner = false, edit = false } = {}) => {
    const { elements: els, rootId } = materialize(item, at, { corner, existing: elements });
    loadFontsFor(els);
    setElements((prev) => [...prev, ...els]);
    select([rootId]);
    if (edit) setUI({ editingId: rootId });
    return rootId;
  };
  const insertAtCenter = (item, opts) => insertAt(item, viewportCenter(), opts);

  // Connector tool: each end attaches to the element under it (the side is
  // picked automatically, so it re-aims as things move) or stays a free point.
  const drawConnector = ({ start, end, dragged }) => {
    if (!dragged) return;
    const under = (p) =>
      [...elements].reverse().find((el) => el.type !== 'connector' && !el.hidden && p.x >= el.x && p.x <= el.x + el.width && p.y >= el.y && p.y <= el.y + el.height);
    const ea = under(start);
    const eb = under(end);
    const from = ea ? { id: ea.id } : { x: start.x, y: start.y };
    const to = eb && eb !== ea ? { id: eb.id } : { x: end.x, y: end.y };
    const byId = new Map(elements.map((e) => [e.id, e]));
    const conn = makeConnector(newId('connector'), from, to, (id) => byId.get(id) || null);
    setElements((prev) => [...prev, conn]);
    select([conn.id]);
  };

  // Drawing tools: a dragged box, or a click (width 0) for a default size.
  const onDraw = (tool, box, points) => {
    if (tool === 'connector') {
      drawConnector(points);
      setActiveTool('move');
      return;
    }
    const base =
      tool === 'frame' ? { ...FRAMES[0], width: 800, height: 600 } : tool === 'ellipse' ? SHAPES.find((s) => s.key === 'circle') : tool === 'text' ? { ...TEXT_STYLES[2], content: 'Type something' } : SHAPES[0];
    const sized = box.width ? { ...base, width: Math.round(box.width), height: Math.round(tool === 'text' ? Math.max(box.height, 40) : box.height) } : base;
    if (box.width) insertAt(sized, { x: box.x, y: box.y }, { corner: true, edit: tool === 'text' });
    else insertAt(sized, { x: box.x, y: box.y }, { edit: tool === 'text' });
    setActiveTool('move');
  };

  // Drag from a panel (or files from the desktop) onto the canvas.
  const onCanvasDrop = async (e, itemJson) => {
    const at = screenToWorld(e.clientX, e.clientY);
    if (itemJson) {
      const item = JSON.parse(itemJson);
      if (item.componentId) {
        const main = allMains().get(item.componentId);
        if (main) insertInstance(item.componentId, { x: at.x - main.root.width / 2, y: at.y - main.root.height / 2 });
      } else insertAt(item, at);
      return;
    }
    const files = [...(e.dataTransfer?.files || [])];
    let offset = 0;
    for (const f of files) {
      try {
        const img = await fileToImage(f);
        setUploads((u) => [img, ...u]);
        const size = fitSize(img.width, img.height);
        insertAt(imageItem(img.src, size.width, size.height), { x: at.x + offset, y: at.y + offset });
        offset += 24;
      } catch (err) {
        console.warn(err.message);
      }
    }
  };

  // --- arranging ---------------------------------------------------------------
  const duplicateSelection = () => {
    if (!selectedIds.length) return;
    // Duplicating a main component makes an instance of it (two mains with
    // one component id would fight over its instances).
    if (selection.length === 1 && selection[0].component?.role === 'main') {
      insertInstance(selection[0].component.id, { x: selection[0].x + 24, y: selection[0].y + 24 });
      return;
    }
    const { elements: copies, ids } = duplicate(elements, selectedIds);
    setElements((prev) => [...prev, ...copies]);
    select(ids);
  };
  const deleteSelection = () => (selectedIds.length === 1 ? deleteElement(selectedIds[0]) : deleteElements(selectedIds));

  const reorder = (dir) => {
    if (!selectedIds.length) return;
    if (dir === 'front') return bringToFrontMultiple(selectedIds);
    if (dir === 'back') return sendToBackMultiple(selectedIds);
    setElements((prev) => {
      const arr = [...prev];
      const ids = new Set(selectedIds);
      const step = dir === 'forward' ? 1 : -1;
      const order = step === 1 ? [...arr.keys()].reverse() : [...arr.keys()];
      for (const i of order) {
        const j = i + step;
        if (!ids.has(arr[i].id) || j < 0 || j >= arr.length || ids.has(arr[j].id)) continue;
        [arr[i], arr[j]] = [arr[j], arr[i]];
      }
      return arr;
    });
  };

  // Single element: align inside its frame. Several: align to each other.
  const alignTo = (dir) => {
    if (selection.length > 1) return alignElements(dir);
    const el = selection[0];
    const p = el?.parentId && elements.find((e) => e.id === el.parentId);
    if (!p) return;
    const pos = {
      left: { x: p.x },
      right: { x: p.x + p.width - el.width },
      'center-h': { x: p.x + (p.width - el.width) / 2 },
      top: { y: p.y },
      bottom: { y: p.y + p.height - el.height },
      'center-v': { y: p.y + (p.height - el.height) / 2 },
    }[dir];
    if (pos) updateElement(el.id, pos);
  };

  // Shift+A (Figma): a frame gets auto layout; anything else is wrapped in a
  // new auto-layout frame. On a frame that already has it, it's a no-op.
  const addAutoLayout = () => {
    if (!selectedIds.length) return;
    const el = selection[0];
    if (selection.length === 1 && el.type === 'container') {
      if (el.layout?.mode) return;
      const kids = elements.filter((k) => k.parentId === el.id);
      const spanX = kids.length ? Math.max(...kids.map((k) => k.x + k.width)) - Math.min(...kids.map((k) => k.x)) : 0;
      const spanY = kids.length ? Math.max(...kids.map((k) => k.y + k.height)) - Math.min(...kids.map((k) => k.y)) : 0;
      updateElement(el.id, { layout: { ...DEFAULT_LAYOUT, mode: spanX > spanY ? 'row' : 'column', hugH: false } }, false);
      return;
    }
    const res = wrapInAutoLayout(elements, selectedIds, newId);
    if (!res) return;
    setElements(res.elements);
    select([res.frameId]);
  };
  const setLayout = (id, patch) => {
    const el = elements.find((e) => e.id === id);
    if (!el) return;
    updateElement(id, { layout: patch === null ? undefined : { ...DEFAULT_LAYOUT, ...(el.layout || {}), ...patch } }, false);
  };

  const copyCode = async (id) => {
    const page = selectActivePage(store.getState());
    const code = page ? nodeToJsx(page, id) : '';
    try {
      await navigator.clipboard.writeText(code);
      return true;
    } catch {
      return false;
    }
  };

  // --- components -----------------------------------------------------------
  const allMains = () => mainsOf(Object.values(pageElements).flat());
  const components = useMemo(() => {
    const mains = mainsOf(Object.values(pageElements).flat());
    return [...mains.values()].map(({ root, parts }) => ({
      id: root.component.id,
      name: root.component.name || 'Component',
      set: root.component.set || root.component.id,
      variant: root.component.variant,
      rootId: root.id,
      elements: [root, ...parts.values()],
    }));
  }, [pageElements]);

  const insertInstance = (componentId, at) => {
    const main = allMains().get(componentId);
    if (!main) return null;
    const pos = at || (() => {
      const c = viewportCenter();
      return { x: c.x - main.root.width / 2, y: c.y - main.root.height / 2 };
    })();
    const { elements: els, rootId } = instantiate(main, { x: Math.round(pos.x), y: Math.round(pos.y) }, newId);
    setElements((prev) => [...prev, ...els]);
    select([rootId]);
    return rootId;
  };

  // Ctrl+Alt+K: the selection becomes a main component (several elements
  // are wrapped in a frame first).
  const createComponent = () => {
    if (!selectedIds.length) return;
    let next = elements;
    let rootId = selectedIds[0];
    if (selectedIds.length > 1 || selection[0].type !== 'container') {
      const res = wrapInAutoLayout(elements, selectedIds, newId, { withLayout: false });
      if (!res) return;
      next = res.elements;
      rootId = res.frameId;
    }
    const root = next.find((e) => e.id === rootId);
    if (root.component) return;
    const name = root.screen || (root.content ? String(root.content).slice(0, 24) : 'Component');
    setElements(makeMain(next, rootId, { componentId: newId('cmp'), name }));
    select([rootId]);
  };

  const updateComponent = (rootId, patch) => {
    const el = elements.find((e) => e.id === rootId);
    if (el?.component) updateElement(rootId, { component: { ...el.component, ...patch } }, false);
  };

  // A new variant: a copy of the main next to it, in the same set.
  const addVariant = (rootId) => {
    const el = elements.find((e) => e.id === rootId);
    if (el?.component?.role !== 'main') return;
    const set = el.component.set || el.component.id;
    const siblings = components.filter((c) => c.set === set);
    const { elements: copies, ids } = duplicate(elements, [rootId], 0);
    const dx = el.width + 40;
    const moved = copies.map((c) => ({ ...c, x: c.x + dx * siblings.length }));
    moved[0] = { ...moved[0], component: { id: newId('cmp'), name: el.component.name, role: 'main', set, variant: `Variant ${siblings.length + 1}` } };
    setElements((prev) => [
      ...prev.map((e) => (e.id === rootId && !e.component.set ? { ...e, component: { ...e.component, set, variant: e.component.variant || 'Default' } } : e)),
      ...moved,
    ]);
    select([ids[0]]);
  };

  const swapInstanceVariant = (instanceId, componentId) => {
    const target = allMains().get(componentId);
    if (target) setElements((prev) => swapVariant(prev, instanceId, target, newId));
  };
  const resetInstance = (instanceId) => {
    const el = elements.find((e) => e.id === instanceId);
    const main = el?.component && allMains().get(el.component.id);
    if (main) setElements((prev) => swapVariant(prev, instanceId, main, newId));
  };
  const detachInstance = (instanceId) => setElements((prev) => detach(prev, instanceId));
  const goToMain = (componentId) => {
    for (const [pid, els] of Object.entries(pageElements)) {
      const main = els.find((e) => e.component?.role === 'main' && e.component.id === componentId);
      if (main) {
        if (pid !== activePageId) switchPage(pid);
        setTimeout(() => select([main.id]), 0);
        return;
      }
    }
  };

  // --- prototype ----------------------------------------------------------------
  const frames = elements.filter((e) => e.type === 'container' && !e.parentId);
  const setLink = (id, link) => updateElement(id, { link: link === null ? undefined : { trigger: 'click', transition: 'dissolve', duration: 0.3, ...link } }, false);

  // --- variables ----------------------------------------------------------------
  const variables = useStore(store, selectVariables);
  const variableMode = ui.variableMode;
  const addVariable = (value = '#ff6b00') => {
    const id = newId('v').replace(/[^a-z0-9-]/gi, '');
    const count = Object.keys(variables).length + 1;
    store.getState().setVariable(id, { name: `Colour ${count}`, values: { Light: value, Dark: value } });
    return id;
  };

  const toggleSelect = (id) => select(selectedIds.includes(id) ? selectedIds.filter((i) => i !== id) : [...selectedIds, id]);

  const magicEdit = () => {
    const el = selection[0];
    const what = selection.length > 1 ? `${selection.length} selected elements` : `the selected ${el.type}${el.content && el.type !== 'image' ? ` “${String(el.content).slice(0, 40)}”` : ''}`;
    setInput(`Change ${what}: `);
    // Opens Arix's chat bar on the canvas (the mascot), prefilled.
    setUI({ arixChat: true });
  };

  const theme = ui.themes[ui.mode];
  const documentImages = useMemo(
    () =>
      Object.values(pageElements)
        .flat()
        .filter((el) => el.type === 'image')
        .map((el) => ({ src: el.content, width: el.width, height: el.height })),
    [pageElements],
  );

  const selectedFrame = selection.length === 1 && selection[0].type === 'container' && !selection[0].parentId ? selection[0] : null;

  return {
    actions: {
      router, project, presence,
      title: project?.title || project?.plan?.name || 'Untitled design',
      setTitle: (title) => persist({ title }),
      mode: ui.mode,
      setMode: (mode) => {
        // Pro opens with Layers on the left, like Figma.
        // Panels stay as they are (collapsed by default); in Pro the rail's
        // Layers tab is the natural first stop when one is opened.
        setUI(mode === 'pro' ? { mode, flyoutView: null, railTab: 'layers' } : { mode, flyoutView: null });
        persist({ ui: { ...(project?.ui || {}), mode } });
      },
      theme,
      toggleTheme: () => {
        const themes = { ...ui.themes, [ui.mode]: theme === 'dark' ? 'light' : 'dark' };
        setUI({ themes });
        try {
          localStorage.setItem(THEME_KEY, JSON.stringify(themes));
        } catch {
          /* storage blocked */
        }
      },
      setUI, flyoutView: ui.flyoutView, pagesOpen: ui.pagesOpen,
      openView: (view) => setUI({ flyoutOpen: true, flyoutView: ui.flyoutView === view ? null : view }),
      undo, redo, canUndo: history.length > 0, canRedo,
      setPlanOpen, setShowLivePreview, setShowResponsive, showOnlyDisplay, setShowOnlyDisplay, setShowShareModal, handleExportCode, prepareDeployment, continueToCode,
      // Publish this page's design: the same standalone index.html as
      // "Download code", handed to Deployer.io to review and deploy.
      deployCanvas: () => {
        const doc = store.getState().doc;
        const files = generateExportFiles(elements, variablesCss(doc.variables, doc.modes));
        setDraft({
          source: 'canvas',
          name: project?.title || project?.plan?.name || 'Canvas design',
          projectId: ensureProjectId(),
          files: { 'index.html': files['index.html'] },
        });
        router.push('/deployer');
      },
      shortcutsOpen, setShortcutsOpen,
      elements, selection, selectedIds, selectWithGroup, toggleSelect, select, selectedFrame,
      updateElement, updateSelection, applyCss, applyColor, currentColor, computedStyle,
      // { id: patch } for several elements at once (Arix's fixes); one undo step.
      patchElements: (map) => updateElements(Object.keys(map), (el) => map[el.id], false),
      insertAt, insertAtCenter, duplicateSelection, deleteSelection, reorder, alignTo, alignElements, groupElements, ungroupElements,
      brand, setBrand: (b) => persist({ brand: b }), brandIsCustom: !!project?.brand, plan: project?.plan,
      uploads, addUpload: (img) => setUploads((u) => [img, ...u]), documentImages,
      activeTool, setActiveTool, dragSelectEnabled, setDragSelectEnabled,
      pages, activePageId, switchPage, addPage, renamePage, deletePage, pageElements,
      messages, input, setInput, handleSendMessage, isTyping, scrollRef,
      magicEdit,
      addAutoLayout, setLayout, copyCode,
      components, insertInstance, createComponent, updateComponent, addVariant, swapInstanceVariant, resetInstance, detachInstance, goToMain,
      frames, setLink, designTab: ui.designTab, presenting: ui.presenting,
      variables, variableMode, addVariable,
      setVariable: (id, patch) => store.getState().setVariable(id, patch),
      setVariableMode: (m) => store.getState().setVariableMode(m),
      toggleHidden: () => updateSelection((el) => ({ hidden: !el.hidden })),
      zoom, zoomTo, fitToScreen,
      notes, setNote: (pid, text) => setNotes((n) => ({ ...n, [pid]: text })),
    },
    onDraw,
    onCanvasDrop,
    theme,
    mode: ui.mode,
    shortcutsOpen,
    setShortcutsOpen,
    duplicateSelection,
    addAutoLayout,
    createComponent,
    toggleHidden: () => updateSelection((el) => ({ hidden: !el.hidden })),
    variables,
    variableMode,
  };
}
