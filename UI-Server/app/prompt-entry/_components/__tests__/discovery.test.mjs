// Blueprint.io adaptive discovery — the engine behind the Build page's right panel.
// Run: npm run test:discovery
import test from 'node:test';
import assert from 'node:assert/strict';

const d = await import('../discovery.js');
const { guessProductType, featuresFor, withAnswers, activeInferred } = await import('../blueprint.js');
const { buildSpec, specText } = await import('../spec.js');

// A session as the hook runs it: inferred topics are covered, required first, bounded.
function session(prompt, mode = 'fullstack') {
  const type = guessProductType(prompt, mode);
  const answers = [];
  const skipped = [];
  let asked = 0;
  const state = () => {
    const inferred = activeInferred(prompt, mode, type, answers);
    const ctx = d.discoveryContext({ prompt, mode, type, answers: [...answers, ...Object.values(inferred)] });
    return { inferred, ctx };
  };
  return {
    type,
    answers,
    skipped,
    next() {
      const { inferred, ctx } = state();
      const covered = new Set([...answers.map((a) => a.topic), ...skipped, ...Object.keys(inferred)]);
      const topic = asked >= d.MAX_QUESTIONS ? null : d.nextTopicByImpact(ctx, covered);
      if (!topic) return null;
      asked += 1;
      return d.questionModel(topic, ctx, 'asked');
    },
    answer(q, label, extra = {}) {
      const o = q.options.find((x) => x.label === label) || q.options[0];
      const entry = { topic: q.topic, question: q.question, answer: o.label, values: [o.value || o.label], features_on: o.features_on || [], features_off: o.features_off || [], ...extra };
      const merged = [...answers.filter((a) => a.topic !== q.topic), entry];
      const { ctx } = state();
      const r = d.reconcile(d.discoveryContext({ prompt, mode, type, answers: merged }), merged, q.topic);
      answers.splice(0, answers.length, ...r.answers);
      void ctx;
      return r;
    },
    assess() {
      const { inferred, ctx } = state();
      return d.assess(ctx, { answers, inferred, skipped, asked });
    },
    inferred: () => state().inferred,
  };
}

test('every question carries the structured fields', () => {
  const s = session('A CRM for my small sales team to track customers and deals');
  const q = s.next();
  for (const k of ['question_id', 'category', 'question', 'purpose', 'input_type', 'options', 'required', 'dependencies', 'status']) assert.ok(k in q, k);
  assert.equal(q.status, 'asked');
  assert.ok(['single_select', 'multi_select'].includes(q.input_type));
});

test('vague idea: required questions first, nothing invented', () => {
  const s = session('an app for my business');
  const inf = s.inferred();
  assert.equal(inf.business?.answer, 'Run my own business better');
  assert.equal(inf.business.source, 'description');
  const order = [];
  for (let q = s.next(); q && order.length < 4; q = s.next()) {
    order.push(q.topic);
    s.answer(q, q.options[0].label);
  }
  assert.ok(order.every((t) => d.TOPIC_META[t].required), `required first: ${order}`);
  assert.ok(!order.includes('business'), 'the description already said it — not asked again');
});

test('detailed SaaS prompt needs fewer questions than a vague one', () => {
  const detailed = session('A B2B SaaS subscription dashboard for small businesses with Google sign-in, admin roles, a minimal design, Stripe payments and analytics charts');
  const vague = session('an app');
  const inf = detailed.inferred();
  assert.deepEqual(Object.keys(inf).sort(), ['auth', 'business', 'design', 'users'].sort());
  assert.ok(detailed.assess().requiredMissing.length < vague.assess().requiredMissing.length);
  assert.deepEqual(detailed.assess().requiredMissing, ['features']);
  const q = detailed.next();
  assert.equal(q.topic, 'features');
  detailed.answer(q, q.options[0].label);
  assert.ok(detailed.assess().enough, 'enough to plan after one answer');
  assert.ok(detailed.assess().assumptions.includes('auth'), 'Google sign-in is an assumption until confirmed');
});

test('e-commerce store: store-shaped options', () => {
  const s = session('An online store selling handmade candles with Stripe checkout');
  assert.equal(s.type, 'E_COMMERCE');
  const ctx = d.discoveryContext({ prompt: 'An online store selling handmade candles with Stripe checkout', mode: 'fullstack', type: s.type, answers: [] });
  const offer = d.questionModel('offer', ctx);
  assert.deepEqual(offer.options.map((o) => o.label), ['Physical products', 'Digital products', 'Both']);
  const db = d.questionModel('database', ctx);
  assert.ok(db.options.some((o) => o.label === 'Orders'));
});

test('portfolio website: no sign-in assumed, so no roles question', () => {
  const s = session('A minimal portfolio website to show my photography', 'frontend');
  const inf = s.inferred();
  assert.equal(inf.auth.answer, 'No sign-in needed');
  assert.equal(inf.design.answer, 'Clean and minimal');
  const asked = [];
  for (let q = s.next(); q; q = s.next()) {
    asked.push(q.topic);
    s.answer(q, q.options[0].label);
  }
  assert.ok(!asked.includes('roles') && !asked.includes('auth') && !asked.includes('design'), asked.join(','));
  assert.ok(asked.length <= d.MAX_QUESTIONS);
});

test('existing application change is recognised', () => {
  const s = session('Add a reporting page to our existing dashboard app and change our app navigation');
  assert.equal(s.inferred().existing?.answer, 'Extending an app I already have');
});

test('skipped questions are not asked again; questions never repeat', () => {
  const s = session('A booking app where clients reserve 30-minute slots');
  const seen = new Set();
  let q = s.next();
  s.skipped.push(q.topic);
  for (q = s.next(); q; q = s.next()) {
    assert.ok(!seen.has(q.topic), `asked twice: ${q.topic}`);
    assert.ok(!s.skipped.includes(q.topic));
    seen.add(q.topic);
    s.answer(q, q.options[0].label);
  }
});

test('changing an answer drops dependents that no longer apply and flags others', () => {
  const s = session('A CRM for my small sales team to track customers and deals');
  // like the hook's Edit: the question is rebuilt without the answer being edited
  const ctx0 = (editing) => d.discoveryContext({ prompt: 'x crm', mode: 'fullstack', type: 'SAAS_DASHBOARD', answers: s.answers.filter((a) => a.topic !== editing) });
  s.answer(d.questionModel('auth', ctx0()), 'Email and password');
  s.answer(d.questionModel('roles', ctx0()), 'Admins and members');
  assert.ok(s.answers.some((a) => a.topic === 'roles'));
  const r = s.answer(d.questionModel('auth', ctx0('auth')), 'No sign-in needed');
  assert.ok(!s.answers.some((a) => a.topic === 'roles'), 'roles dropped');
  assert.equal(r.dropped[0].topic, 'roles');
  assert.match(r.dropped[0].reason, /Authentication/);
  // unrelated answers survive
  s.answer(d.questionModel('design', ctx0()), 'Dark and modern');
  s.answer(d.questionModel('auth', ctx0('auth')), 'Email and password');
  assert.ok(s.answers.some((a) => a.topic === 'design'));
});

test('let AI decide picks the recommended choice', () => {
  const ctx = d.discoveryContext({ prompt: 'a crm', mode: 'fullstack', type: 'SAAS_DASHBOARD', answers: [] });
  assert.equal(d.delegatedChoice(d.questionModel('deployment', ctx)).option.label, 'Aakaar Cloud (recommended)');
  const features = d.delegatedChoice(d.questionModel('features', ctx));
  assert.ok(features.picked.length >= 1);
  assert.equal(d.questionModel('business', ctx).delegable, false, 'only the person knows their business');
});

test('agent questions are validated before use', () => {
  assert.ok(d.validQuestion({ question: 'Who uses it?', options: [{ label: 'Me' }, { label: 'My team' }] }));
  assert.ok(!d.validQuestion({ question: 'Who?', options: [{ label: 'Me' }, { label: 'Team' }] }));
  assert.ok(!d.validQuestion({ question: 'Who uses it?', options: [{ label: 'Only one' }] }));
  assert.ok(!d.validQuestion({ question: 'Who uses it?', options: 'Me, team' }));
  assert.ok(!d.validQuestion(null));
});

test('discovery is bounded', () => {
  const s = session('an app');
  let n = 0;
  for (let q = s.next(); q; q = s.next()) {
    n += 1;
    s.answer(q, q.options[0].label);
  }
  assert.ok(n <= d.MAX_QUESTIONS, `${n} questions`);
});

test('the spec separates what you said from assumptions', () => {
  const prompt = 'A B2B SaaS subscription dashboard for small businesses with Google sign-in and a minimal design';
  const type = guessProductType(prompt, 'fullstack');
  const answers = [{ topic: 'features', question: 'Which features?', answer: 'User accounts, Analytics & charts', values: ['user_accounts', 'analytics'], features_on: ['analytics'], features_off: [] },
    { topic: 'deployment', question: 'Where?', answer: 'Aakaar Cloud (recommended)', values: [], features_on: [], features_off: [], delegated: true }];
  const inferred = activeInferred(prompt, 'fullstack', type, answers);
  const spec = buildSpec({ prompt, mode: 'fullstack', type, answers, inferred, features: featuresFor(type, [...answers, ...Object.values(inferred)]) });
  const items = Object.fromEntries(spec.sections.flatMap((s) => s.items.map((x) => [`${s.id}.${x.label}`, x])));
  assert.equal(items['auth.Sign-in'].source, 'description');
  assert.equal(items['deployment.Hosting'].source, 'ai');
  assert.equal(items['features.First release'].source, 'you');
  assert.ok(spec.assumptions.some((a) => a.topic === 'auth') && spec.assumptions.some((a) => a.topic === 'deployment'));
  assert.deepEqual(spec.unresolved, []);
  assert.ok(spec.readyToBuild && spec.needsReview, 'nothing required missing, but assumptions to look at');
  for (const id of ['overview', 'audience', 'pages', 'design', 'features', 'data', 'auth', 'integrations', 'deployment', 'seo', 'maintenance', 'security']) assert.ok(spec.sections.some((s) => s.id === id), id);
  const text = specText(spec);
  assert.match(text, /Sign-in: Email plus Google \(assumed from the description\)/);
  assert.match(text, /Hosting: Aakaar Cloud \(recommended\) \(chosen by the AI\)/);
});

test('the agent hand-off tags assumptions and AI choices', () => {
  const prompt = 'A portfolio website, no login, minimal';
  const answers = [{ topic: 'deployment', question: 'Where should it be hosted?', answer: 'Aakaar Cloud (recommended)', delegated: true }];
  const text = withAnswers(prompt, answers, activeInferred(prompt, 'frontend', 'CONTENT_SITE', answers));
  assert.match(text, /chosen by the AI/);
  assert.match(text, /No sign-in needed \(assumed from the description — not confirmed\)/);
  assert.ok(!/Aakaar Cloud.*assumed/.test(text));
});
