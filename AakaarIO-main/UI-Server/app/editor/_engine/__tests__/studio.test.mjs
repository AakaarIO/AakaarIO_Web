import test from 'node:test';
import assert from 'node:assert/strict';
import { materialize, duplicate, SHAPES, FRAMES, FONT_COMBOS, comboItem, imageItem } from '../../_lib/insert.js';
import { cssText, jsxStyleEntries, elementInlineStyle, textAlignOf, forAIContext } from '../../_lib/elementStyle.js';
import { pageFromLegacy, pageToLegacy } from '../legacy.js';
import { pageToComponents } from '../toTailwind.js';

const json = (v) => JSON.stringify(v);
const frame = { id: 'f', type: 'container', x: 0, y: 0, width: 800, height: 600, style: '', content: '', locked: false };

test('materialize centres an item and nests it in the frame under it', () => {
  const { elements, rootId } = materialize(SHAPES[0], { x: 400, y: 300 }, { existing: [frame] });
  assert.equal(elements.length, 1);
  assert.equal(elements[0].id, rootId);
  assert.deepEqual([elements[0].x, elements[0].y], [280, 220]);
  assert.equal(elements[0].parentId, 'f');
  assert.deepEqual(elements[0].css, SHAPES[0].css);
  assert.ok(!('key' in elements[0]) && !('name' in elements[0]));
});

test('frames and multi-element items stay top level; children are placed relative to the root', () => {
  const desktop = materialize(FRAMES[0], { x: 10, y: 10 }, { existing: [frame], corner: true });
  assert.equal(desktop.elements[0].parentId, undefined);
  assert.ok(!('frame' in desktop.elements[0]));
  const combo = materialize(comboItem(FONT_COMBOS[0]), { x: 100, y: 50 }, { existing: [frame], corner: true });
  assert.equal(combo.elements.length, 3);
  assert.equal(combo.elements[0].parentId, undefined);
  assert.deepEqual(combo.elements.slice(1).map((e) => [e.parentId, e.x, e.y]), [[combo.rootId, 100, 50], [combo.rootId, 100, 162]]);
});

test('duplicate copies children and groups with fresh ids', () => {
  const els = [
    frame,
    { id: 'a', type: 'text', parentId: 'f', x: 10, y: 10, width: 5, height: 5, content: 'A', groupId: 'g1' },
    { id: 'b', type: 'text', parentId: 'f', x: 20, y: 20, width: 5, height: 5, content: 'B', groupId: 'g1' },
    { id: 'other', type: 'text', x: 0, y: 0, width: 1, height: 1, content: 'not copied' },
  ];
  const { elements, ids } = duplicate(els, ['f']);
  assert.equal(elements.length, 3);
  assert.equal(ids.length, 1);
  const [f2, a2, b2] = elements;
  assert.equal(f2.id, ids[0]);
  assert.deepEqual([a2.parentId, b2.parentId], [f2.id, f2.id]);
  assert.equal(a2.groupId, b2.groupId);
  assert.notEqual(a2.groupId, 'g1');
  assert.deepEqual([a2.x, a2.y], [34, 34]);
  // duplicating only a child keeps its parent
  assert.equal(duplicate(els, ['a']).elements[0].parentId, 'f');
});

test('elements with css and images round-trip through the v2 document', () => {
  const els = [
    { ...frame, css: { background: '#fff', borderRadius: 24 } },
    { id: 't', type: 'text', parentId: 'f', x: 5, y: 5, width: 100, height: 40, content: 'Hi', style: '', css: { fontFamily: "'Poppins'", fontSize: 32, textAlign: 'center' }, locked: false },
    { id: 'img', ...imageItem('data:image/png;base64,AAAA', 120, 80), parentId: 'f', x: 50, y: 60, locked: false },
  ];
  assert.equal(json(pageToLegacy(pageFromLegacy(els))), json(els));
  assert.equal(textAlignOf(els[1]), 'center');
});

test('inline style assembly and export helpers', () => {
  const el = { customGradient: { background: 'red', borderRadius: '4px' }, css: { background: 'blue', fontSize: 18 }, effects: { opacity: 50 } };
  assert.deepEqual(elementInlineStyle(el), { background: 'blue', borderRadius: '4px', fontSize: 18, opacity: 0.5 });
  assert.equal(cssText({ fontSize: 18, fontWeight: 700, lineHeight: 1.2, backgroundColor: '#fff' }), 'font-size: 18px; font-weight: 700; line-height: 1.2; background-color: #fff;');
  assert.deepEqual(jsxStyleEntries({ fontFamily: "'Lora'", fontSize: 18 }), ["fontFamily: '\\'Lora\\''", 'fontSize: 18']);
  assert.equal(forAIContext([{ type: 'image', content: 'data:huge' }])[0].content, '[image]');
});

test('toTailwind exports images and toolbar styles', () => {
  const page = pageFromLegacy([
    { ...frame, screen: 'Home' },
    { id: 'img', ...imageItem('data:image/png;base64,AAAA', 120, 80), parentId: 'f', x: 50, y: 60, locked: false },
    { id: 't', type: 'text', parentId: 'f', x: 5, y: 5, width: 100, height: 40, content: 'Hi', style: '', css: { fontSize: 32 }, locked: false },
  ]);
  const [c] = pageToComponents(page);
  assert.match(c.code, /<img className="absolute" style=\{\{[^}]*objectFit: 'cover' \}\} src="data:image\/png;base64,AAAA" alt="" \/>/);
  assert.match(c.code, /fontSize: 32/);
});
