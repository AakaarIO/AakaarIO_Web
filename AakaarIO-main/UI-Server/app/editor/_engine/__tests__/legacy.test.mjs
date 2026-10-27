import test from 'node:test';
import assert from 'node:assert/strict';
import { produce, enablePatches } from 'immer';

enablePatches();
import { elementsFromPlan } from '../../../../lib/canvasFromPlan.js';
import { LIBRARY_COMPONENTS } from '../../_lib/library.js';
import { pageFromLegacy, pageToLegacy, reconcilePage, deepEqual } from '../legacy.js';
import { appPlan, sitePlan, libraryElements, fallbackElements, editedElements } from './fixtures.mjs';

const roundTrip = (els) => pageToLegacy(pageFromLegacy(els));
const json = (v) => JSON.stringify(v);

const realWorld = {
  'Blueprint app plan': elementsFromPlan(appPlan).elements,
  'Blueprint content site': elementsFromPlan(sitePlan).elements,
  'fallback design': fallbackElements,
  'edited elements (effects, groups, floats)': editedElements,
  ...Object.fromEntries(LIBRARY_COMPONENTS.map((item) => [`library: ${item.name}`, libraryElements(item)])),
};

for (const [name, els] of Object.entries(realWorld)) {
  test(`round-trips byte-for-byte: ${name}`, () => {
    assert.equal(json(roundTrip(els)), json(els));
  });
}

test('children are stored relative to their parent', () => {
  const page = pageFromLegacy(fallbackElements);
  assert.deepEqual([page.nodes['logo-1'].x, page.nodes['logo-1'].y], [40, 30]);
  assert.equal(page.nodes['logo-1'].parentId, 'container-1');
  assert.equal(page.nodes['container-1'].type, 'frame');
  assert.equal(page.nodes['btn-1'].kind, 'button');
  assert.equal(page.nodes['headline-1'].characters, 'A todo app');
});

test('effects map onto structured fields', () => {
  const card = pageFromLegacy(editedElements).nodes.card;
  assert.equal(card.opacity, 80);
  assert.equal(card.texture, 'grain');
  assert.equal(card.blendMode, 'screen');
  assert.deepEqual(card.effects.map((e) => e.type), ['drop-shadow', 'layer-blur']);
  assert.equal(card.meta.legacy.customGradient.borderRadius, '12px');
});

test('a missing or cyclic parent is kept but treated as a root', () => {
  const els = [
    { id: 'a', type: 'text', x: 5, y: 5, width: 10, height: 10, parentId: 'gone' },
    { id: 'b', type: 'container', x: 0, y: 0, width: 10, height: 10, parentId: 'c' },
    { id: 'c', type: 'container', x: 100, y: 100, width: 10, height: 10, parentId: 'b' },
    { id: 'd', type: 'text', x: 1, y: 2, width: 3, height: 4, parentId: 'd' },
  ];
  const page = pageFromLegacy(els);
  assert.equal(page.nodes.a.parentId, null);
  assert.equal(page.nodes.b.parentId, null);
  assert.equal(page.nodes.d.parentId, null);
  assert.equal(json(pageToLegacy(page)), json(els));
});

test('duplicate ids are made unique, everything else is kept', () => {
  const els = [
    { id: 'x', type: 'text', x: 0, y: 0, width: 1, height: 1, content: 'one' },
    { id: 'x', type: 'text', x: 5, y: 5, width: 1, height: 1, content: 'two' },
    { id: 'x', type: 'text', x: 9, y: 9, width: 1, height: 1, content: 'three' },
  ];
  const out = roundTrip(els);
  assert.deepEqual(out.map((e) => e.id), ['x', 'x~2', 'x~3']);
  assert.deepEqual(out.map((e) => e.content), ['one', 'two', 'three']);
});

test('unknown element types and odd values survive', () => {
  const els = [
    { id: 'img', type: 'image', x: 1, y: 2, width: 3, height: 4, src: '/a.png', effects: 'weird' },
    { id: 'c', type: 'container', x: 0, y: 0, width: 9, height: 9, content: 'label on a frame', screen: 'Home' },
  ];
  assert.equal(json(roundTrip(els)), json(els));
});

test('conversion is idempotent (no collaboration echo loops)', () => {
  const once = roundTrip(editedElements);
  assert.equal(json(roundTrip(once)), json(once));
});

test('reconcile only touches what changed', () => {
  const page = { ...pageFromLegacy(fallbackElements), id: 'p', name: 'P' };
  const next = fallbackElements.map((el) => (el.id === 'btn-1' ? { ...el, content: 'Buy now' } : el));
  const patches = [];
  const out = produce(page, (d) => reconcilePage(d, next), (p) => patches.push(...p));
  assert.deepEqual(patches.map((p) => p.path.join('.')), ['nodes.btn-1.label']);
  assert.equal(json(pageToLegacy(out)), json(next));
  assert.equal(out.nodes['logo-1'], page.nodes['logo-1'], 'untouched nodes keep identity');
});

test('reconcile: moving a parent without its children keeps the children in place', () => {
  const page = pageFromLegacy(fallbackElements);
  // updateElement(id, {x}, shouldMoveChildren=false) — a resize from the left edge
  const next = fallbackElements.map((el) => (el.id === 'container-1' ? { ...el, x: el.x - 100, width: el.width + 100 } : el));
  const out = produce(page, (d) => reconcilePage(d, next));
  assert.equal(json(pageToLegacy(out)), json(next));
  assert.equal(out.nodes['logo-1'].x, 140);
});

test('reconcile handles inserts, deletes and reordering', () => {
  const page = pageFromLegacy(fallbackElements);
  const next = [fallbackElements[3], fallbackElements[0], { id: 'new', type: 'text', x: 1, y: 1, width: 1, height: 1, content: 'n' }];
  const out = produce(page, (d) => reconcilePage(d, next));
  assert.equal(json(pageToLegacy(out)), json(next));
  assert.ok(!out.nodes['logo-1']);
});

test('deepEqual ignores undefined-valued keys like JSON does', () => {
  assert.ok(deepEqual({ a: 1, b: undefined }, { a: 1 }));
  assert.ok(!deepEqual({ a: [1, 2] }, { a: [2, 1] }));
});

test('unchanged nodes give back the same element object', () => {
  const page = pageFromLegacy(fallbackElements);
  const a = pageToLegacy(page);
  const next = produce(page, (d) => reconcilePage(d, a.map((el) => (el.id === 'btn-1' ? { ...el, content: 'Buy' } : el))));
  const b = pageToLegacy(next);
  assert.equal(b[0], a[0]);
  assert.equal(b[1], a[1]);
  assert.notEqual(b[3], a[3]);
  // a parent move changes children's absolute position, so they're new objects
  const moved = produce(next, (d) => { d.nodes['container-1'].x += 10; });
  const c = pageToLegacy(moved);
  assert.notEqual(c[1], b[1]);
  assert.equal(c[1].x, b[1].x + 10);
});

test('auto layout, sizing, constraints and visibility are first-class node fields', () => {
  const els = [
    { id: 'f', type: 'container', x: 0, y: 0, width: 100, height: 50, content: '', style: '', locked: false, layout: { mode: 'row', gap: 8, padding: [4, 4, 4, 4] } },
    { id: 'a', type: 'text', parentId: 'f', x: 4, y: 4, width: 20, height: 20, content: 'a', style: '', locked: false, sizing: { w: 'fill', h: 'fixed' }, hidden: true },
    { id: 'b', type: 'text', parentId: 'f', x: 30, y: 4, width: 20, height: 20, content: 'b', style: '', locked: false, constraints: { h: 'right', v: 'top' }, hidden: false },
  ];
  const page = pageFromLegacy(els);
  assert.equal(page.nodes.f.layout.mode, 'row');
  assert.equal(page.nodes.a.sizing.w, 'fill');
  assert.equal(page.nodes.a.visible, false);
  assert.equal(page.nodes.b.visible, true);
  assert.equal(page.nodes.b.constraints.h, 'right');
  assert.ok(!('layout' in page.nodes.f.meta.legacy));
  assert.equal(json(pageToLegacy(page)), json(els));
});
