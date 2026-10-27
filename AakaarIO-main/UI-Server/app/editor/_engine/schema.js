// The v2 document model (ARCHITECTURE.md §4).
//
//   doc = {
//     version: 2,
//     pageOrder: [pageId],
//     pages: { [pageId]: { id, name, order: [nodeId], nodes: { [nodeId]: Node } } },
//   }
//
// Nodes are stored per page because ids are only unique within a page
// (the fallback design and Blueprint frames reuse ids such as
// "container-1" on every page). `order` is the flat paint order — the
// same order the legacy element array had, so stacking is unchanged.
// Hierarchy is `parentId`; children are derived (see tree.js).
//
// Node (phase 1):
//   id, type: 'frame' | 'text' | 'widget', kind?: 'button' | 'input' | 'logo',
//   parentId: string | null, x, y (relative to parent), width, height,
//   rotation, visible, locked, groupId?,
//   characters? (text), label? (widget),
//   className (raw Tailwind — structured fills/strokes come with the phase 3 Inspector),
//   effects: [{ type: 'drop-shadow', enabled, x, y, blur, spread, color } | { type: 'layer-blur', radius }],
//   opacity? (0–100, as the Effects panel edits it), blendMode?, texture?,
//   layout?, sizing?, constraints? (auto layout and constraints, see layout.js),
//   animation?, meta: { screen?, legacyKeys, effectsKeys?, legacy: {…unmapped keys} }

export const DOC_VERSION = 2;

// Legacy element type → node type (+ widget kind).
export const LEGACY_TYPES = {
  container: { type: 'frame' },
  text: { type: 'text' },
  button: { type: 'widget', kind: 'button' },
  input: { type: 'widget', kind: 'input' },
  logo: { type: 'widget', kind: 'logo' },
  connector: { type: 'connector' },
};

export function legacyTypeOf(node) {
  if (node.type === 'frame') return 'container';
  if (node.type === 'text') return 'text';
  if (node.type === 'widget') return node.kind;
  if (node.type === 'connector') return 'connector';
  return node.meta?.legacyType || node.type;
}

export function createPage(id, name) {
  return { id, name, order: [], nodes: {} };
}

export function createDocument(pages = [{ id: 'page-1', name: 'Page 1' }]) {
  // variables: { [id]: { name, values: { [mode]: cssColour } } }; modes: names.
  const doc = { version: DOC_VERSION, pageOrder: [], pages: {}, variables: {}, modes: ['Light', 'Dark'] };
  for (const p of pages) {
    doc.pageOrder.push(p.id);
    doc.pages[p.id] = createPage(p.id, p.name);
  }
  return doc;
}
