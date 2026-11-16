// Design direction and brand on the Blueprint plan.
// Run: npm run test:discovery
import test from 'node:test';
import assert from 'node:assert/strict';

const d = await import('../design.js');
const { buildPlan } = await import('../plan.js');
const { featuresFor, stackFor } = await import('../blueprint.js').then((m) => ({ featuresFor: m.featuresFor, stackFor: m.stackFor }));

const T = (id, category, style, tone = 'dark') => ({ id, name: id, category, style, description: `${id}.`, pages: ['Home', 'About'], preview: { tone } });
const CATALOG = [
  T('dash-1', 'SaaS Applications', 'Dark'),
  T('land-1', 'Landing Pages', 'Bold'),
  T('land-2', 'Landing Pages', 'Bold'),
  T('port-1', 'Portfolios', 'Minimal', 'light'),
  T('port-2', 'Portfolios', 'Dark'),
  T('blog-1', 'Blogs & Content', 'Minimal', 'light'),
  T('boot-1', 'Startup Boilerplates', 'Glass'),
  T('fun-1', 'Funky & Experimental', 'Neon'),
  T('fun-2', 'Funky & Experimental', 'Brutalist'),
];

const WEB = ['Landing Pages', 'Portfolios', 'Blogs & Content', 'Startup Boilerplates'];

test('six recommendations: relevant templates first, new styles first, all different templates', () => {
  const six = d.pickDesigns(CATALOG, 'CONTENT_SITE');
  assert.equal(six.length, 6);
  assert.equal(new Set(six.map((t) => t.id)).size, 6, 'no template twice');
  // every website template fits before anything off-topic
  assert.ok(six.every((t) => WEB.includes(t.category)), six.map((t) => t.category).join(', '));
  // a new visual style is preferred before a second template of the same
  // style: the fixture's website templates come in 4 styles
  const firstFour = six.slice(0, 4).map((t) => t.style);
  assert.equal(new Set(firstFour).size, 4, `styles: ${firstFour}`);
});

test('off-topic domains never beat general-purpose visual templates', () => {
  const few = [T('port-1', 'Portfolios', 'Minimal'), T('edu-1', 'Education', 'Soft'), T('fun-1', 'Funky & Experimental', 'Neon')];
  assert.deepEqual(d.pickDesigns(few, 'CONTENT_SITE').map((t) => t.id), ['port-1', 'fun-1', 'edu-1']);
});

test('fewer than six when the catalog has fewer, never invented', () => {
  assert.equal(d.pickDesigns(CATALOG.slice(0, 2), 'CONTENT_SITE').length, 2);
  assert.deepEqual(d.pickDesigns([], 'CONTENT_SITE'), []);
});

test('brand changes recompute the palette and type; unknown values fall back', () => {
  const base = d.applyDesign({}, { theme: 'dark', accent: 'orange', font: 'geist' });
  const blueLight = d.applyDesign(base, { theme: 'light', accent: 'blue', font: 'editorial' });
  assert.equal(blueLight.colors.find((c) => c.name === 'Accent').hex, '#2563EB');
  assert.equal(blueLight.colors.find((c) => c.name === 'Background').hex, '#FFFFFF');
  assert.match(blueLight.typography, /Playfair/);
  const bad = d.applyDesign(base, { accent: 'not-a-colour', font: 'nope', theme: 'sepia' });
  assert.equal(bad.accent, 'orange');
  assert.equal(bad.font, 'geist');
  assert.equal(bad.theme, 'dark');
});

test('following a template keeps its identity; scratch drops it', () => {
  const base = d.applyDesign({ direction: 'Clean', baseDirection: 'Clean' }, { theme: 'dark' });
  const picked = d.designFromTemplate(base, { ...CATALOG[3], version: '1.2.0' });
  assert.deepEqual(picked.template, { id: 'port-1', name: 'port-1', style: 'Minimal', category: 'Portfolios', pages: ['Home', 'About'], version: '1.2.0' });
  assert.equal(picked.theme, 'light');
  assert.equal(picked.origin, 'recommended');
  const scratch = d.designFromScratch(picked);
  assert.equal(scratch.template, null);
  assert.equal(scratch.origin, 'scratch');
  assert.equal(scratch.direction, 'Clean');
});

test('the plan carries a structured design, following a catalog template when one was picked', () => {
  const answers = [];
  const type = 'CONTENT_SITE';
  const features = featuresFor(type, answers);
  const args = { prompt: 'A portfolio for a designer', mode: 'frontend', type, answers, features, stack: stackFor('frontend', features) };
  const plain = buildPlan(args).design;
  for (const k of ['theme', 'accent', 'font', 'colors', 'typography', 'origin']) assert.ok(plain[k] != null, k);
  assert.equal(plain.template, null);
  const tpl = { ...CATALOG[4], source: 'catalog', prompt: 'x' };
  const withTpl = buildPlan({ ...args, template: tpl }).design;
  assert.equal(withTpl.template.id, 'port-2');
  assert.equal(withTpl.origin, 'catalog');
});
