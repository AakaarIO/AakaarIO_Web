import test from 'node:test';
import assert from 'node:assert/strict';
import { mainsOf, instantiate, syncInstances, swapVariant, detach, makeMain } from '../components.js';
import { anchor, sideToward, routePath, settleConnectors, makeConnector } from '../connectors.js';
import { pageFromLegacy, pageToLegacy } from '../legacy.js';
import { createEditorStore, selectElements, selectVariables } from '../../_store/editorStore.js';

const json = (v) => JSON.stringify(v);
let n = 0;
const nid = (t) => `${t}-n${n++}`;
const card = [
  { id: 'm', type: 'container', x: 0, y: 0, width: 200, height: 100, content: '', style: '', css: { background: '#fff' }, locked: false, component: { id: 'cmp1', name: 'Card', role: 'main' } },
  { id: 'mt', type: 'text', parentId: 'm', x: 10, y: 10, width: 100, height: 20, content: 'Title', style: '', css: { color: '#000' }, locked: false },
];

test('instantiate copies the main with refs, placed where asked', () => {
  const { elements, rootId } = instantiate(mainsOf(card).get('cmp1'), { x: 500, y: 300 }, nid);
  assert.equal(elements.length, 2);
  assert.deepEqual(elements[0].component, { id: 'cmp1', role: 'instance' });
  assert.equal(elements[1].ref, 'mt');
  assert.equal(elements[1].parentId, rootId);
  assert.deepEqual([elements[1].x, elements[1].y], [510, 310]);
});

test('editing the main updates instances, keeping overrides', () => {
  const inst = instantiate(mainsOf(card).get('cmp1'), { x: 500, y: 0 }, nid).elements;
  // the instance overrides its title text
  let page = [...card, ...inst.map((e) => (e.ref === 'mt' ? { ...e, content: 'My title' } : e))];
  const prev = mainsOf(page);
  // main: title colour and position change, a new part appears, background changes
  page = page.map((e) => (e.id === 'mt' ? { ...e, content: 'New default', css: { color: '#f00' }, x: 20 } : e.id === 'm' ? { ...e, css: { background: '#eee' } } : e));
  page.push({ id: 'mb', type: 'button', parentId: 'm', x: 10, y: 60, width: 80, height: 30, content: 'Go', style: '', locked: false });
  const out = syncInstances(page, prev, mainsOf(page), nid);
  const root = out.find((e) => e.component?.role === 'instance');
  const title = out.find((e) => e.ref === 'mt');
  const btn = out.find((e) => e.ref === 'mb');
  assert.equal(root.css.background, '#eee');
  assert.equal(title.content, 'My title', 'override kept');
  assert.equal(title.css.color, '#f00', 'non-overridden change propagated');
  assert.equal(title.x, 520);
  assert.ok(btn && btn.parentId === root.id && btn.x === 510 && btn.y === 60);
  // removing a part from the main removes it from instances
  const prev2 = mainsOf(out);
  const without = out.filter((e) => e.id !== 'mb');
  const out2 = syncInstances(without, prev2, mainsOf(without), nid);
  assert.ok(!out2.some((e) => e.ref === 'mb'));
  // no change in the main → same array
  assert.equal(syncInstances(out2, mainsOf(out2), mainsOf(out2), nid), out2);
});

test('variants swap; detach makes plain elements; makeMain marks a root', () => {
  const ghost = [
    { id: 'g', type: 'container', x: 0, y: 300, width: 200, height: 60, content: '', style: '', css: { background: 'transparent' }, locked: false, component: { id: 'cmp2', name: 'Card', role: 'main', set: 'cmp1', variant: 'Ghost' } },
    { id: 'gt', type: 'text', parentId: 'g', x: 5, y: 305, width: 100, height: 20, content: 'Ghost', style: '', locked: false },
  ];
  const inst = instantiate(mainsOf(card).get('cmp1'), { x: 500, y: 0 }, nid);
  const page = [...card, ...ghost, ...inst.elements];
  const swapped = swapVariant(page, inst.rootId, mainsOf(page).get('cmp2'), nid);
  const root = swapped.find((e) => e.id === inst.rootId);
  assert.equal(root.component.id, 'cmp2');
  assert.deepEqual([root.x, root.y, root.height], [500, 0, 60]);
  assert.equal(swapped.find((e) => e.parentId === inst.rootId).content, 'Ghost');
  const plain = detach(swapped, inst.rootId);
  assert.ok(!plain.find((e) => e.id === inst.rootId).component);
  assert.ok(!plain.some((e) => e.parentId === inst.rootId && e.ref));
  assert.equal(makeMain([{ id: 'x', type: 'container' }], 'x', { componentId: 'c9', name: 'Hero' })[0].component.role, 'main');
});

test('component, ref, link and connector fields round-trip', () => {
  const els = [
    ...card,
    { id: 'i', type: 'container', x: 400, y: 0, width: 200, height: 100, content: '', style: '', locked: false, component: { id: 'cmp1', role: 'instance' }, link: { trigger: 'click', to: 'm', transition: 'dissolve' } },
    { id: 'it', type: 'text', parentId: 'i', x: 410, y: 10, width: 100, height: 20, content: 'Title', style: '', locked: false, ref: 'mt' },
    { id: 'c', type: 'connector', x: 0, y: 0, width: 10, height: 10, from: { id: 'm', side: 'right' }, to: { x: 900, y: 50 }, route: 'elbow', startCap: 'none', endCap: 'arrow', content: 'next', style: '', css: { color: '#000' }, locked: false },
  ];
  const page = pageFromLegacy(els);
  assert.equal(page.nodes.c.type, 'connector');
  assert.deepEqual(page.nodes.i.interactions, [{ trigger: 'click', to: 'm', transition: 'dissolve' }]);
  assert.equal(page.nodes.it.ref, 'mt');
  assert.equal(json(pageToLegacy(page)), json(els));
});

test('connector routing and anchors', () => {
  const r = { x: 0, y: 0, width: 100, height: 50 };
  assert.deepEqual(anchor(r, 'right'), { x: 100, y: 25, dir: [1, 0] });
  assert.equal(sideToward(r, { x: 50, y: 500 }), 'bottom');
  assert.match(routePath({ x: 0, y: 0, dir: [1, 0] }, { x: 200, y: 100, dir: [-1, 0] }, 'elbow').d, /^M 0 0 L 24 0 L 100 0 L 100 100 L 176 100 L 200 100$/);
  assert.match(routePath({ x: 0, y: 0 }, { x: 10, y: 10 }, 'straight').d, /^M 0 0 L 10 10$/);
  assert.match(routePath({ x: 0, y: 0, dir: [1, 0] }, { x: 100, y: 0, dir: [-1, 0] }, 'curved').d, /^M 0 0 C /);
});

test('connectors follow their shapes, keep free ends when dragged, survive deletes', () => {
  const a = { id: 'a', type: 'container', x: 0, y: 0, width: 100, height: 100, content: '', style: '', locked: false };
  const b = { id: 'b', type: 'container', x: 400, y: 0, width: 100, height: 100, content: '', style: '', locked: false };
  const rect = (id) => [a, b].find((e) => e.id === id);
  const c = makeConnector('c', { id: 'a', side: 'right' }, { id: 'b', side: 'left' }, rect);
  assert.deepEqual([c.x, c.y, c.width, c.height], [88, 38, 324, 24]);
  // b moves down: the connector's box grows with it
  let prev = [a, b, c];
  let next = [a, { ...b, y: 300 }, c];
  let out = settleConnectors(prev, next);
  assert.deepEqual([out[2].y, out[2].height], [38, 324]);
  // b deleted: its end becomes a free point where b's anchor was
  prev = out;
  next = out.filter((e) => e.id !== 'b');
  out = settleConnectors(prev, next);
  assert.deepEqual(out[1].to, { x: 400, y: 350 });
  // dragging the connector moves the free end, not the attached one
  prev = out;
  next = out.map((e) => (e.id === 'c' ? { ...e, x: e.x + 10, y: e.y + 20 } : e));
  out = settleConnectors(prev, next);
  assert.deepEqual(out[1].to, { x: 410, y: 370 });
  assert.equal(out[1].from.id, 'a');
});

test('store: instances follow mains across pages, in one undo step; variables are undoable', () => {
  const store = createEditorStore();
  const s = store.getState();
  s.loadCanvas({ pages: [{ id: 'p1', name: 'Components' }, { id: 'p2', name: 'Home' }], activePageId: 'p1', pageElements: { p1: card, p2: [] } });
  s.setActivePageId('p2');
  const inst = instantiate(mainsOf(card).get('cmp1'), { x: 0, y: 0 }, nid).elements;
  s.setElements(inst);
  s.setActivePageId('p1');
  s.setElements((prev) => prev.map((e) => (e.id === 'mt' ? { ...e, content: 'Renamed' } : e)));
  const p2 = store.getState().getPageElements().p2;
  assert.equal(p2.find((e) => e.ref === 'mt').content, 'Renamed');
  s.undo();
  assert.equal(store.getState().getPageElements().p2.find((e) => e.ref === 'mt').content, 'Title');

  s.setVariable('brand', { name: 'Brand', values: { Light: '#ff6b00', Dark: '#ffb26b' } });
  assert.equal(selectVariables(store.getState()).brand.values.Dark, '#ffb26b');
  s.undo();
  assert.equal(selectVariables(store.getState()).brand, undefined);
  assert.ok(selectElements(store.getState()).length >= 2);
});

test('export: links navigate between screens; connectors are left out; tokens per mode', async () => {
  const { pageToComponents } = await import('../toTailwind.js');
  const { variablesCss, variableStyle, variableIdOf } = await import('../../_lib/variables.js');
  const page = pageFromLegacy([
    { id: 'home', type: 'container', x: 0, y: 0, width: 300, height: 200, content: '', style: '', locked: false, screen: 'Home' },
    { id: 'go', type: 'button', parentId: 'home', x: 10, y: 10, width: 80, height: 30, content: 'Go', style: '', locked: false, link: { to: 'about', trigger: 'click' } },
    { id: 'about', type: 'container', x: 400, y: 0, width: 300, height: 200, content: '', style: '', locked: false, screen: 'About' },
    { id: 'c', type: 'connector', x: 0, y: 0, width: 1, height: 1, from: { id: 'home' }, to: { id: 'about' }, content: '', style: '', locked: false },
  ]);
  const [home] = pageToComponents(page);
  assert.match(home.code, /onClick=\{\(\) => \(window.location.hash = '#\/About'\)\}/);
  assert.doesNotMatch(pageToComponents(page).map((c) => c.code).join(''), /connector/);
  const vars = { brand: { name: 'Brand', values: { Light: '#ff6b00', Dark: '#ffb26b' } } };
  assert.equal(variablesCss(vars), ':root {\n  --cv-brand: #ff6b00; /* Brand */\n}\n\n[data-mode="Dark"] {\n  --cv-brand: #ffb26b; /* Brand */\n}');
  assert.deepEqual(variableStyle(vars, 'Dark'), { '--cv-brand': '#ffb26b' });
  assert.equal(variableIdOf('var(--cv-brand)'), 'brand');
});
