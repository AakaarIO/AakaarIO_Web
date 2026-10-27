// Spatial index over a page's elements (absolute rects) for marquee
// selection and point hits, so a drag-select doesn't scan every element.

import RBush from 'rbush';

const cache = new WeakMap();

// Built once per element array (the store hands out a stable array until
// the page changes), so repeated queries during a gesture are cheap.
export function indexElements(elements) {
  let tree = cache.get(elements);
  if (tree) return tree;
  tree = new RBush();
  tree.load(
    elements.map((el, i) => ({
      minX: el.x,
      minY: el.y,
      maxX: el.x + el.width,
      maxY: el.y + el.height,
      i,
    })),
  );
  cache.set(elements, tree);
  return tree;
}

// Elements whose rect touches the given rect (edges count), in paint order.
export function queryRect(elements, rect) {
  const hits = indexElements(elements).search({
    minX: rect.x,
    minY: rect.y,
    maxX: rect.x + rect.width,
    maxY: rect.y + rect.height,
  });
  return hits.sort((a, b) => a.i - b.i).map((h) => elements[h.i]);
}

// Topmost element under a point, optionally filtered.
export function elementAt(elements, x, y, filter = () => true) {
  const hits = indexElements(elements)
    .search({ minX: x, minY: y, maxX: x, maxY: y })
    .sort((a, b) => b.i - a.i);
  for (const h of hits) if (filter(elements[h.i])) return elements[h.i];
  return null;
}
