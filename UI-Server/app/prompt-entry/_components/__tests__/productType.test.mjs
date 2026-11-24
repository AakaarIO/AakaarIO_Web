// What kind of product a description (or a picked template) is.
// Run: npm run test:discovery
import test from 'node:test';
import assert from 'node:assert/strict';

const { guessProductType, typeForTemplate } = await import('../blueprint.js');
const { discoveryContext } = await import('../discovery.js');
const { TEMPLATES } = await import('../data.js');

const starter = (id) => TEMPLATES.find((t) => t.id === id);

test('a portfolio with a contact form is a website, not a real-time app', () => {
  const p = starter('portfolio').prompt; // "...a contact form with name, email, and message..."
  assert.equal(guessProductType(p, 'frontend'), 'CONTENT_SITE');
  assert.equal(guessProductType(p, 'fullstack'), 'CONTENT_SITE');
});

test('blog and agency starters are websites', () => {
  for (const id of ['blog', 'agency']) assert.equal(guessProductType(starter(id).prompt, 'frontend'), 'CONTENT_SITE', id);
});

test('a picked template decides the type', () => {
  assert.equal(guessProductType('anything at all', 'fullstack', starter('portfolio')), 'CONTENT_SITE');
  assert.equal(guessProductType('anything at all', 'frontend', starter('ecommerce')), 'E_COMMERCE');
  assert.equal(typeForTemplate({ id: 'p1', source: 'catalog', category: 'Portfolios', name: 'Designer' }), 'CONTENT_SITE');
  assert.equal(typeForTemplate({ id: 'm1', source: 'catalog', category: 'Marketplaces', name: 'Market' }), 'MARKETPLACE');
  // ambiguous category: decided by the template's own description
  assert.equal(typeForTemplate({ id: 'c1', source: 'catalog', category: 'SaaS Applications', name: 'Team chat', prompt: 'A real-time team chat with channels and direct messages.' }), 'REAL_TIME');
  assert.equal(typeForTemplate(null), null);
});

test('a CRM is a data app even when typed in Website mode', () => {
  assert.equal(guessProductType('creste s crm', 'frontend'), 'CRUD_APP');
  assert.equal(guessProductType('A CRM for a small sales team', 'fullstack'), 'CRUD_APP');
  // a marketing site about a CRM product is still a website
  assert.equal(guessProductType('A landing page website for our CRM product', 'frontend'), 'CONTENT_SITE');
});

test('real products of each kind still classify', () => {
  assert.equal(guessProductType('A team chat app with channels, direct messages and live updates', 'fullstack'), 'REAL_TIME');
  assert.equal(guessProductType('A hiring tool that collects job applications and surveys', 'fullstack'), 'FORM_HEAVY');
  assert.equal(guessProductType('An online shop with a cart and checkout', 'fullstack'), 'E_COMMERCE');
});

test('a contact form\'s email and message fields are not Emails or Messaging features', () => {
  const ctx = discoveryContext({ prompt: starter('portfolio').prompt, mode: 'frontend', type: 'CONTENT_SITE', answers: [] });
  assert.ok(!ctx.features.has('messaging'), 'messaging');
  assert.ok(!ctx.features.has('email'), 'email');
  const chat = discoveryContext({ prompt: 'Send welcome emails and let users chat', mode: 'fullstack', type: 'REAL_TIME', answers: [] });
  assert.ok(chat.features.has('messaging') && chat.features.has('email'));
});
