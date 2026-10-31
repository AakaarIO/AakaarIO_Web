import test from 'node:test';
import assert from 'node:assert/strict';
import { produceWithPatches } from 'immer';
import { pageFromLegacy, pageToLegacy, reconcilePage } from '../legacy.js';
import { moveNodes, resizeNode, addPage, deletePage, setPageList } from '../commands.js';
import { record, undo, redo, seal, emptyHistory, COALESCE_MS } from '../history.js';
import { buildSnapTargets, snapMove } from '../snapping.js';
import { queryRect, elementAt } from '../hitTest.js';
import { descendants, topLevel, absoluteRect } from '../tree.js';
import { pageToComponents, jsxText, componentName } from '../toTailwind.js';
import { createDocument } from '../schema.js';
import { fallbackElements, editedElements } from './fixtures.mjs';

const docWith = (els) => {
  const doc = createDocument([{ id: 'p1', name: 'Page 1' }]);
  Object.assign(doc.pages.p1, pageFromLegacy(els));
  return doc;
};
const legacy = (doc, pid = 'p1') => pageToLegacy(doc.pages[pid]);
const byId = (els) => Object.fromEntries(els.map((e) => [e.id, e]));

// Run a recipe the way the store does and record it.
function commit(state, label, recipe, opts = {}, now = 0) {
  const [doc, patches, inverse] = produceWithPatches(state.doc, recipe);
  return { doc, history: record(state.history, { label, patches, inverse, ...opts }, now) };
}

test('moving a frame moves its whole subtree with one write', () => {
  const doc = docWith(fallbackElements.map((e) => ({ ...e, locked: false })));
  const [next, patches] = produceWithPatches(doc, (d) => moveNodes(d.pages.p1, ['container-1', 'logo-1'], 50, -20));
  assert.equal(patches.length, 2, 'only container x and y change');
  const els = byId(legacy(next));
  assert.deepEqual([els['container-1'].x, els['container-1'].y], [-400, -320]);
  assert.deepEqual([els['logo-1'].x, els['logo-1'].y], [-360, -290]);
  assert.deepEqual([els['btn-1'].x, els['btn-1'].y], [-50, 210]);
});

test('locked nodes do not move', () => {
  const doc = docWith(fallbackElements); // container-1 is locked
  const [next] = produceWithPatches(doc, (d) => moveNodes(d.pages.p1, ['container-1'], 10, 10));
  assert.equal(byId(legacy(next))['container-1'].x, -450);
});

test('resizing from the top-left keeps children where they were', () => {
  const doc = docWith(editedElements);
  const [next] = produceWithPatches(doc, (d) => resizeNode(d.pages.p1, 'card', { x: 0, y: -10, width: 330.25, height: 206.5 }));
  const els = byId(legacy(next));
  assert.deepEqual([els.card.x, els.card.y, els.card.width, els.card.height], [0, -10, 330.25, 206.5]);
  assert.deepEqual([els.title.x, els.title.y], [30.75, 20.125]);
});

test('tree helpers', () => {
  const page = pageFromLegacy(fallbackElements);
  assert.deepEqual([...descendants(page, ['container-1'])].sort(), ['btn-1', 'headline-1', 'logo-1']);
  assert.deepEqual(topLevel(page, ['logo-1', 'container-1']), ['container-1']);
  assert.deepEqual(absoluteRect(page, 'btn-1'), { x: -100, y: 230, width: 200, height: 60 });
});

test('undo and redo restore exact states', () => {
  let s = { doc: docWith(fallbackElements), history: emptyHistory() };
  const v0 = legacy(s.doc);
  s = commit(s, 'Move', (d) => moveNodes(d.pages.p1, ['btn-1'], 10, 0), { coalesce: false }, 0);
  const v1 = legacy(s.doc);
  s = commit(s, 'Edit', (d) => reconcilePage(d.pages.p1, v1.map((e) => (e.id === 'btn-1' ? { ...e, content: 'Go' } : e))), {}, 5000);
  const v2 = legacy(s.doc);
  assert.equal(s.history.past.length, 2);

  let u = undo(s.doc, s.history);
  assert.deepEqual(legacy(u.doc), v1);
  u = undo(u.doc, u.history);
  assert.deepEqual(legacy(u.doc), v0);
  assert.equal(undo(u.doc, u.history), null);

  let r = redo(u.doc, u.history);
  assert.deepEqual(legacy(r.doc), v1);
  r = redo(r.doc, r.history);
  assert.deepEqual(legacy(r.doc), v2);
  assert.equal(r.entry.pageId, 'p1');
});

test('rapid edits to the same field coalesce into one undo step', () => {
  let s = { doc: docWith(fallbackElements), history: emptyHistory() };
  const v0 = legacy(s.doc);
  for (let i = 1; i <= 5; i++) {
    const cur = legacy(s.doc);
    s = commit(s, 'Edit', (d) => reconcilePage(d.pages.p1, cur.map((e) => (e.id === 'btn-1' ? { ...e, width: 200 + i } : e))), {}, i * 100);
  }
  assert.equal(s.history.past.length, 1);
  assert.deepEqual(legacy(undo(s.doc, s.history).doc), v0);

  // …but not across a pause, a different field, or a sealed entry
  const cur = legacy(s.doc);
  s = commit(s, 'Edit', (d) => reconcilePage(d.pages.p1, cur.map((e) => (e.id === 'btn-1' ? { ...e, width: 300 } : e))), {}, 500 + COALESCE_MS + 1);
  assert.equal(s.history.past.length, 2);
  s.history = seal(s.history);
  const cur2 = legacy(s.doc);
  s = commit(s, 'Edit', (d) => reconcilePage(d.pages.p1, cur2.map((e) => (e.id === 'btn-1' ? { ...e, width: 301 } : e))), {}, 500 + COALESCE_MS + 2);
  assert.equal(s.history.past.length, 3);
});

test('a new edit clears redo', () => {
  let s = { doc: docWith(fallbackElements), history: emptyHistory() };
  s = commit(s, 'Move', (d) => moveNodes(d.pages.p1, ['btn-1'], 1, 0), { coalesce: false });
  const u = undo(s.doc, s.history);
  assert.equal(u.history.future.length, 1);
  const s2 = commit({ doc: u.doc, history: u.history }, 'Move', (d) => moveNodes(d.pages.p1, ['btn-1'], 2, 0), { coalesce: false });
  assert.equal(s2.history.future.length, 0);
});

test('undo of patches that no longer apply drops history instead of throwing', () => {
  let s = { doc: docWith(fallbackElements), history: emptyHistory() };
  s = commit(s, 'Move', (d) => moveNodes(d.pages.p1, ['btn-1'], 1, 0), { coalesce: false });
  // A collaborator's canvas replaced the page entirely
  const replaced = { ...s.doc, pages: { p1: { id: 'p1', name: 'Page 1', order: [], nodes: {} } } };
  const u = undo(replaced, s.history);
  assert.equal(u.entry, null);
  assert.equal(u.history.past.length, 0);
});

test('page commands', () => {
  const doc = createDocument([{ id: 'a', name: 'A' }]);
  const [d1] = produceWithPatches(doc, (d) => addPage(d, 'b', 'B'));
  assert.deepEqual(d1.pageOrder, ['a', 'b']);
  const [d2] = produceWithPatches(d1, (d) => deletePage(d, 'a'));
  assert.deepEqual(d2.pageOrder, ['b']);
  const [d3] = produceWithPatches(d2, (d) => deletePage(d, 'b'));
  assert.deepEqual(d3.pageOrder, ['b'], 'the last page cannot be deleted');
  const [d4] = produceWithPatches(d1, (d) => setPageList(d, [{ id: 'b', name: 'Bee' }, { id: 'c', name: 'C' }]));
  assert.deepEqual(d4.pageOrder, ['b', 'c']);
  assert.equal(d4.pages.b.name, 'Bee');
  assert.ok(!d4.pages.a);
});

test('snapping pulls edges and centres within the threshold', () => {
  const targets = buildSnapTargets([{ x: 100, y: 0, width: 50, height: 50 }]);
  // left edge 97 → 100
  let s = snapMove({ x: 0, y: 300, width: 20, height: 20 }, 97, 0, targets, 6);
  assert.equal(s.dx, 100);
  assert.equal(s.guides[0].axis, 'x');
  assert.equal(s.guides[0].v, 100);
  // centre 125 ± 4
  s = snapMove({ x: 0, y: 300, width: 20, height: 20 }, 111, 0, targets, 6);
  assert.equal(s.dx, 115);
  // out of range: untouched, no guide
  s = snapMove({ x: 0, y: 300, width: 20, height: 20 }, 60, 3, targets, 6);
  assert.deepEqual([s.dx, s.dy, s.guides.length], [60, 3, 0]);
});

test('hit testing', () => {
  const els = legacy(docWith(fallbackElements));
  const hits = queryRect(els, { x: -420, y: -280, width: 20, height: 20 });
  assert.deepEqual(hits.map((e) => e.id), ['container-1', 'logo-1']);
  assert.equal(elementAt(els, -50, 250).id, 'btn-1');
  assert.equal(elementAt(els, -50, 250, (e) => e.type === 'container').id, 'container-1');
});

test('toTailwind: one component per top-level frame, children nested and relative', () => {
  const page = pageFromLegacy([...fallbackElements, { id: 'loose', type: 'text', x: 0, y: 0, width: 1, height: 1, content: 'not a frame' }]);
  page.nodes['container-1'].meta.screen = 'home page';
  const [c] = pageToComponents(page);
  assert.equal(c.name, 'HomePage');
  assert.match(c.code, /^export default function HomePage\(\)/);
  assert.match(c.code, /className="relative overflow-hidden bg-slate-900 overflow-hidden"/);
  assert.match(c.code, /<button className="absolute bg-blue-600" style=\{\{ left: '350px', top: '530px', width: '200px', height: '60px' \}\} type="button">/);
  assert.equal(pageToComponents(page).length, 1);
});

test('toTailwind escapes JSX text and keeps effects', () => {
  const [c] = pageToComponents(pageFromLegacy(editedElements));
  assert.match(c.code, /Hello \{'\{'\}world\{'\}'\} \{'<'\}b\{'>'\}/);
  assert.match(c.code, /boxShadow: '0px 8px 24px 0px rgba\(0,0,0,0.5\)'/);
  assert.match(c.code, /opacity: 0.8/);
  assert.match(c.code, /background: 'linear-gradient/);
  assert.equal(jsxText('a<b'), "a{'<'}b");
  assert.equal(componentName('404 page'), 'Screen404Page');
});
