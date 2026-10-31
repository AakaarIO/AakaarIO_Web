import test from 'node:test';
import assert from 'node:assert/strict';
import { createEditorStore, selectElements, selectPages } from '../../_store/editorStore.js';
import { fallbackElements } from './fixtures.mjs';

const json = (v) => JSON.stringify(v);

function loaded() {
  const store = createEditorStore();
  store.getState().loadElements(fallbackElements);
  return store;
}

test('loading is not an undo step; the legacy array comes back unchanged', () => {
  const store = loaded();
  assert.equal(json(selectElements(store.getState())), json(fallbackElements));
  assert.equal(store.getState().history.past.length, 0);
  assert.equal(store.getState().undo(), false);
});

test('setElements (value and updater) is recorded and undoable', () => {
  const store = loaded();
  const s = store.getState();
  s.setElements((prev) => prev.filter((el) => el.id !== 'btn-1'));
  assert.equal(selectElements(store.getState()).length, 3);
  s.undo();
  assert.equal(json(selectElements(store.getState())), json(fallbackElements));
  s.redo();
  assert.equal(selectElements(store.getState()).length, 3);
});

test('a no-op setElements records nothing', () => {
  const store = loaded();
  store.getState().setElements((prev) => prev);
  store.getState().setElements((prev) => prev.map((el) => ({ ...el })));
  assert.equal(store.getState().history.past.length, 0);
});

test('selectElements is stable until the page changes', () => {
  const store = loaded();
  const a = selectElements(store.getState());
  assert.equal(selectElements(store.getState()), a);
  store.getState().moveNodes(['btn-1'], 5, 5);
  assert.notEqual(selectElements(store.getState()), a);
});

test('native move and resize commands', () => {
  const store = loaded();
  const s = store.getState();
  s.moveNodes(['logo-1'], 10, 0);
  s.resizeNode('btn-1', { x: -110, y: 230, width: 210, height: 60 });
  const els = Object.fromEntries(selectElements(store.getState()).map((e) => [e.id, e]));
  assert.equal(els['logo-1'].x, -400);
  assert.deepEqual([els['btn-1'].x, els['btn-1'].width], [-110, 210]);
  assert.equal(store.getState().history.past.length, 2);
});

test('pages: add, switch, rename, delete; undo returns to the edited page', () => {
  const store = loaded();
  const s = store.getState();
  const p2 = s.addPage();
  assert.equal(store.getState().activePageId, p2);
  assert.deepEqual(selectElements(store.getState()), []);
  s.setElements([{ id: 'x', type: 'text', x: 0, y: 0, width: 10, height: 10, content: 'on page 2' }]);
  s.renamePage(p2, 'Checkout');
  assert.deepEqual(selectPages(store.getState()).map((p) => p.name), ['Page 1', 'Checkout']);

  s.setActivePageId('page-1');
  assert.equal(selectElements(store.getState()).length, 4);
  s.undo(); // the rename
  s.undo(); // the element on page 2 → switches there
  assert.equal(store.getState().activePageId, p2);
  assert.deepEqual(selectElements(store.getState()), []);

  s.deletePage(p2);
  assert.equal(store.getState().activePageId, 'page-1');
  assert.deepEqual(selectPages(store.getState()).map((p) => p.id), ['page-1']);
  s.deletePage('page-1');
  assert.deepEqual(selectPages(store.getState()).map((p) => p.id), ['page-1'], 'the last page stays');
});

test('undoing "add page" while on it falls back to a page that exists', () => {
  const store = loaded();
  const s = store.getState();
  s.addPage();
  s.undo();
  assert.equal(store.getState().activePageId, 'page-1');
});

test('loadCanvas restores a saved multi-page project', () => {
  const store = createEditorStore();
  const page2 = [{ id: 'container-1', type: 'container', x: 0, y: 0, width: 5, height: 5, content: '', style: '', locked: false }];
  store.getState().loadCanvas({
    pages: [{ id: 'a', name: 'Home' }, { id: 'b', name: 'About' }],
    activePageId: 'b',
    pageElements: { a: fallbackElements, b: page2 },
  });
  const st = store.getState();
  assert.equal(st.activePageId, 'b');
  assert.equal(json(selectElements(st)), json(page2), 'same ids on two pages do not collide');
  assert.equal(json(st.getPageElements()), json({ a: fallbackElements, b: page2 }));
  assert.equal(st.history.past.length, 0);
});

test('slider-style rapid edits are one undo step', () => {
  const store = loaded();
  const s = store.getState();
  for (let w = 201; w <= 240; w++) s.setElements((prev) => prev.map((el) => (el.id === 'btn-1' ? { ...el, width: w } : el)));
  assert.equal(store.getState().history.past.length, 1);
  s.undo();
  assert.equal(json(selectElements(store.getState())), json(fallbackElements));
});

test('auto layout is applied as part of the edit, and undone with it', () => {
  const store = createEditorStore();
  store.getState().loadElements([
    { id: 'f', type: 'container', x: 0, y: 0, width: 300, height: 10, content: '', style: '', locked: false, layout: { mode: 'column', gap: 10, padding: [0, 0, 0, 0], hugH: true } },
    { id: 'a', type: 'text', parentId: 'f', x: 0, y: 0, width: 100, height: 20, content: 'a', style: '', locked: false },
  ]);
  const s = store.getState();
  s.setElements((prev) => [...prev, { id: 'b', type: 'text', parentId: 'f', x: 0, y: 500, width: 100, height: 30, content: 'b', style: '', locked: false }]);
  const els = Object.fromEntries(selectElements(store.getState()).map((e) => [e.id, e]));
  assert.deepEqual([els.b.y, els.f.height], [30, 60]);
  assert.equal(store.getState().history.past.length, 1);
  s.undo();
  assert.equal(selectElements(store.getState()).length, 2);
  // resizing a child re-flows its siblings in the same step
  s.resizeNode('a', { x: 0, y: 0, width: 100, height: 50 });
  const after = Object.fromEntries(selectElements(store.getState()).map((e) => [e.id, e]));
  assert.equal(after.f.height, 50);
});
