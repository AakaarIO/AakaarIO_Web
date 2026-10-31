import test from 'node:test';
import assert from 'node:assert/strict';
import { solveAutoLayout, applyConstraints, wrapInAutoLayout, settle } from '../layout.js';

const box = (id, x, y, w, h, extra = {}) => ({ id, type: 'container', x, y, width: w, height: h, content: '', style: '', locked: false, ...extra });
const rect = (els, id) => {
  const e = els.find((x) => x.id === id);
  return [e.x, e.y, e.width, e.height];
};

test('column with gap and padding; frame hugs its height', () => {
  const els = [
    box('f', 100, 100, 300, 50, { layout: { mode: 'column', gap: 10, padding: [20, 20, 20, 20], hugH: true } }),
    box('a', 0, 0, 100, 40, { parentId: 'f' }),
    box('b', 0, 5, 80, 60, { parentId: 'f' }),
  ];
  const out = solveAutoLayout(els);
  assert.deepEqual(rect(out, 'a'), [120, 120, 100, 40]);
  assert.deepEqual(rect(out, 'b'), [120, 170, 80, 60]);
  assert.deepEqual(rect(out, 'f'), [100, 100, 300, 150]); // 20 + 40 + 10 + 60 + 20
});

test('row: justify, align and fill', () => {
  const base = (layout, bSizing) => [
    box('f', 0, 0, 400, 100, { layout: { mode: 'row', gap: 10, padding: [0, 0, 0, 0], hugW: false, hugH: false, ...layout } }),
    box('a', 0, 0, 100, 40, { parentId: 'f' }),
    box('b', 200, 0, 100, 20, { parentId: 'f', ...(bSizing ? { sizing: bSizing } : {}) }),
  ];
  let out = solveAutoLayout(base({ justify: 'center', align: 'center' }));
  assert.deepEqual(rect(out, 'a'), [95, 30, 100, 40]); // free 190 → 95
  assert.deepEqual(rect(out, 'b'), [205, 40, 100, 20]);
  out = solveAutoLayout(base({ justify: 'between', align: 'end' }));
  assert.deepEqual(rect(out, 'b'), [300, 80, 100, 20]);
  out = solveAutoLayout(base({}, { w: 'fill', h: 'fill' }));
  assert.deepEqual(rect(out, 'b'), [110, 0, 290, 100]);
  out = solveAutoLayout(base({ align: 'stretch' }));
  assert.deepEqual(rect(out, 'a'), [0, 0, 100, 100]);
});

test('dragging a child past its sibling reorders it (paint order follows)', () => {
  const laid = solveAutoLayout([
    box('f', 0, 0, 400, 100, { layout: { mode: 'row', gap: 10, padding: [0, 0, 0, 0] } }),
    box('a', 0, 0, 100, 40, { parentId: 'f' }),
    box('b', 110, 0, 100, 40, { parentId: 'f' }),
  ]);
  const dragged = laid.map((e) => (e.id === 'b' ? { ...e, x: -20 } : e));
  const out = solveAutoLayout(dragged);
  assert.deepEqual(out.map((e) => e.id), ['f', 'b', 'a']);
  assert.deepEqual([rect(out, 'b')[0], rect(out, 'a')[0]], [0, 110]);
});

test('no-op returns the same array; elements without layout are untouched', () => {
  const els = [box('x', 1, 2, 3, 4)];
  assert.equal(solveAutoLayout(els), els);
  const laid = solveAutoLayout([box('f', 0, 0, 100, 100, { layout: { mode: 'column', gap: 0, padding: [0, 0, 0, 0], hugH: false } }), box('a', 5, 5, 10, 10, { parentId: 'f' })]);
  assert.equal(solveAutoLayout(laid), laid);
});

test('nested frames: inner hugs first, its subtree moves with it', () => {
  const els = [
    box('outer', 0, 0, 500, 10, { layout: { mode: 'column', gap: 0, padding: [10, 10, 10, 10], hugH: true } }),
    box('inner', 300, 300, 10, 10, { parentId: 'outer', layout: { mode: 'row', gap: 5, padding: [0, 0, 0, 0], hugW: true, hugH: true } }),
    box('i1', 300, 300, 20, 30, { parentId: 'inner' }),
    box('i2', 400, 300, 20, 10, { parentId: 'inner' }),
    box('free', 600, 600, 5, 5, { parentId: 'i1' }), // a non-layout grandchild follows i1
  ];
  const out = solveAutoLayout(els);
  assert.deepEqual(rect(out, 'inner'), [10, 10, 45, 30]);
  assert.deepEqual(rect(out, 'i1'), [10, 10, 20, 30]);
  assert.deepEqual(rect(out, 'i2'), [35, 10, 20, 10]);
  assert.deepEqual(rect(out, 'outer'), [0, 0, 500, 50]);
  assert.deepEqual(rect(out, 'free'), [310, 310, 5, 5]);
});

test('hidden children are skipped', () => {
  const out = solveAutoLayout([
    box('f', 0, 0, 100, 10, { layout: { mode: 'column', gap: 10, padding: [0, 0, 0, 0], hugH: true } }),
    box('a', 0, 0, 10, 10, { parentId: 'f', hidden: true }),
    box('b', 0, 0, 10, 10, { parentId: 'f' }),
  ]);
  assert.deepEqual(rect(out, 'b'), [0, 0, 10, 10]);
  assert.equal(rect(out, 'f')[3], 10);
});

test('constraints when a frame is resized', () => {
  const prev = [
    box('f', 0, 0, 200, 100),
    box('l', 10, 10, 20, 20, { parentId: 'f', constraints: { h: 'left', v: 'top' } }),
    box('r', 170, 70, 20, 20, { parentId: 'f', constraints: { h: 'right', v: 'bottom' } }),
    box('s', 10, 40, 180, 20, { parentId: 'f', constraints: { h: 'leftRight', v: 'center' } }),
    box('k', 50, 25, 100, 50, { parentId: 'f', constraints: { h: 'scale', v: 'scale' } }),
    box('n', 100, 50, 10, 10, { parentId: 'f' }), // no constraints: stays put
  ];
  const next = prev.map((e) => (e.id === 'f' ? { ...e, width: 400, height: 200 } : e));
  const out = applyConstraints(prev, next);
  assert.deepEqual(rect(out, 'l'), [10, 10, 20, 20]);
  assert.deepEqual(rect(out, 'r'), [370, 170, 20, 20]);
  assert.deepEqual(rect(out, 's'), [10, 90, 380, 20]);
  assert.deepEqual(rect(out, 'k'), [100, 50, 200, 100]);
  assert.deepEqual(rect(out, 'n'), [100, 50, 10, 10]);
  // a move without a resize changes nothing
  const moved = prev.map((e) => (e.id === 'f' ? { ...e, x: 50 } : e));
  assert.equal(applyConstraints(prev, moved), moved);
});

test('Shift+A wraps a selection, guessing direction and gap', () => {
  let n = 0;
  const els = [box('p', 0, 0, 1000, 1000), box('a', 100, 100, 80, 40, { parentId: 'p' }), box('b', 200, 100, 80, 40, { parentId: 'p' }), box('c', 300, 110, 80, 40, { parentId: 'p' })];
  const { elements, frameId } = wrapInAutoLayout(els, ['a', 'b', 'c'], () => `new-${n++}`);
  const f = elements.find((e) => e.id === frameId);
  assert.equal(f.parentId, 'p');
  assert.equal(f.layout.mode, 'row');
  assert.equal(f.layout.gap, 20);
  assert.deepEqual(rect(elements, frameId), [100, 100, 280, 40]);
  assert.deepEqual(['a', 'b', 'c'].map((id) => elements.find((e) => e.id === id).parentId), [frameId, frameId, frameId]);
  assert.deepEqual(rect(elements, 'c'), [300, 100, 80, 40]);
  assert.ok(elements.indexOf(f) < elements.findIndex((e) => e.id === 'a'));
});

test('settle runs constraints, then auto layout', () => {
  const prev = [box('f', 0, 0, 100, 100), box('a', 80, 0, 20, 20, { parentId: 'f', constraints: { h: 'right', v: 'top' } })];
  const next = prev.map((e) => (e.id === 'f' ? { ...e, width: 300 } : e));
  assert.deepEqual(rect(settle(prev, next), 'a'), [280, 0, 20, 20]);
});

test('toTailwind turns auto layout into flexbox', async () => {
  const { pageFromLegacy } = await import('../legacy.js');
  const { pageToComponents, nodeToJsx } = await import('../toTailwind.js');
  const page = pageFromLegacy([
    box('f', 0, 0, 400, 100, { screen: 'Home', layout: { mode: 'row', gap: 12, padding: [8, 16, 8, 16], align: 'center', justify: 'between', hugH: true } }),
    { id: 'a', type: 'text', parentId: 'f', x: 16, y: 8, width: 100, height: 40, content: 'A', style: '', locked: false },
    { id: 'b', type: 'button', parentId: 'f', x: 200, y: 8, width: 100, height: 40, content: 'B', style: '', locked: false, sizing: { w: 'fill', h: 'fixed' } },
    { id: 'gone', type: 'text', parentId: 'f', x: 0, y: 0, width: 1, height: 1, content: 'hidden', style: '', locked: false, hidden: true },
  ]);
  const [c] = pageToComponents(page);
  assert.match(c.code, /display: 'flex', flexDirection: 'row', gap: '12px', padding: '8px 16px 8px 16px', justifyContent: 'space-between', alignItems: 'center'/);
  assert.match(c.code, /<div className="relative" style=\{\{ width: '100px', height: '40px', flexShrink: 0 \}\}>/);
  assert.match(c.code, /<button className="relative" style=\{\{ flex: '1 1 0', height: '40px' \}\} type="button">/);
  assert.ok(!/^\s+hidden$/m.test(c.code), 'the hidden layer is not exported');
  assert.match(nodeToJsx(page, 'b'), /^<button className="relative overflow-hidden"/);
});

test('wrapping without layout keeps positions exactly', () => {
  const els = [box('a', 100, 100, 80, 40), box('b', 213, 131, 80, 40)];
  const { elements, frameId } = wrapInAutoLayout(els, ['a', 'b'], () => 'w', { withLayout: false });
  assert.ok(!elements.find((e) => e.id === frameId).layout);
  assert.deepEqual(rect(elements, 'b'), [213, 131, 80, 40]);
  assert.deepEqual(rect(elements, frameId), [100, 100, 193, 71]);
});
