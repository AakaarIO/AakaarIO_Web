// The Build sidebar's personal template feed: who sees what.
// Run: npm run test:discovery
import test from 'node:test';
import assert from 'node:assert/strict';

const { rankTemplates, toSideTemplate } = await import('../templateFeed.js');

const T = (id, category) => ({ id, name: id, category, description: `${id} desc`, prompt: `Build ${id}`, mode: 'fullstack', pages: ['Home'] });
// catalog order = the catalog's own "recommended" order
const CATALOG = [T('saas-a', 'SaaS'), T('shop-a', 'Shops'), T('blog-a', 'Blogs'), T('shop-b', 'Shops'), T('saas-b', 'SaaS'), T('blog-b', 'Blogs')];

const labels = (r) => r.groups.map((g) => g.label);
const ids = (r, id) => r.groups.find((g) => g.id === id)?.items.map((t) => t.id) || [];

test('a new account sees the catalog in recommended order, labelled Popular', () => {
  const r = rankTemplates({ catalogItems: CATALOG });
  assert.deepEqual(labels(r), ['Popular']);
  assert.equal(r.personal, false);
  assert.deepEqual(ids(r, 'foryou'), ['saas-a', 'shop-a', 'blog-a', 'shop-b', 'saas-b', 'blog-b']);
});

test('saved and recently used come first, without repeating a template', () => {
  const r = rankTemplates({
    catalogItems: CATALOG,
    favorites: [{ id: 'blog-b' }],
    recent: [{ id: 'blog-b', action: 'use' }, { id: 'shop-a', action: 'use' }],
  });
  assert.deepEqual(labels(r), ['Saved', 'Recently used', 'For you']);
  assert.deepEqual(ids(r, 'saved'), ['blog-b']);
  assert.deepEqual(ids(r, 'recent'), ['shop-a']);
  const all = r.groups.flatMap((g) => g.items.map((t) => t.id));
  assert.equal(new Set(all).size, all.length, 'no template appears twice');
});

test('For you leans to the categories this account uses', () => {
  const r = rankTemplates({ catalogItems: CATALOG, history: [{ template: 'shop-a' }, { template: 'shop-a' }] });
  assert.equal(r.personal, true);
  assert.deepEqual(ids(r, 'foryou').slice(0, 2), ['shop-a', 'shop-b']);
});

test('two accounts with different signals get different lists', () => {
  const a = rankTemplates({ catalogItems: CATALOG, favorites: [{ id: 'saas-b' }] });
  const b = rankTemplates({ catalogItems: CATALOG, recent: [{ id: 'blog-a', action: 'view' }] });
  assert.notDeepEqual(a.groups.flatMap((g) => g.items.map((t) => t.id)), b.groups.flatMap((g) => g.items.map((t) => t.id)));
});

test('unknown ids and templates without a prompt are ignored', () => {
  const r = rankTemplates({ catalogItems: [...CATALOG, { id: 'empty', name: 'x' }], favorites: [{ id: 'gone' }] });
  assert.ok(!r.groups.some((g) => g.id === 'saved'));
  assert.ok(!ids(r, 'foryou').includes('empty'));
});

test('catalog templates keep what the page needs', () => {
  const t = toSideTemplate(CATALOG[0]);
  assert.deepEqual(Object.keys(t).sort(), ['category', 'desc', 'id', 'mode', 'name', 'pages', 'prompt', 'source']);
  assert.equal(t.source, 'catalog');
  assert.equal(t.desc, 'saas-a desc');
});
