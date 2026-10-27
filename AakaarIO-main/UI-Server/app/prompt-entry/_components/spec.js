/**
 * Blueprint.io project specification
 * ----------------------------------------
 * The reviewable requirements the discovery produced, before (or alongside)
 * the plan. Every line says where it came from, so an assumption is never
 * mistaken for something the person said:
 *
 *   you          answered in the discovery
 *   description  read from the description — an assumption until confirmed
 *   ai           "let AI decide" — the recommended choice
 *   default      what this kind of product usually needs (recommended features)
 *   missing      not answered (optional) — the agents use safe defaults
 *
 * Pure: same input, same spec. The plan (plan.js) is used when it exists for
 * pages, data and API routes; otherwise those are described from the answers.
 */

import { FEATURES, PRODUCT_TYPES } from './blueprint';
import { TOPIC_LABEL, TOPIC_META } from './discovery';

const SOURCE_LABEL = { you: 'You', description: 'From your description', ai: 'AI decided', default: 'Recommended', missing: 'Not answered' };
export { SOURCE_LABEL };

function pick(answers, inferred, topic) {
  const a = answers.find((x) => x.topic === topic);
  if (a) return { value: a.answer, source: a.delegated ? 'ai' : 'you', topic, review: !!a.review };
  if (inferred[topic]) return { value: inferred[topic].answer, source: 'description', topic, evidence: inferred[topic].evidence };
  return { value: null, source: 'missing', topic };
}

const item = (label, v, fallback) => ({ label, value: v.value || fallback || '—', source: v.value ? v.source : fallback ? 'default' : 'missing', topic: v.topic, review: v.review, evidence: v.evidence });

/**
 * buildSpec({ prompt, mode, type, answers, inferred, features, plan })
 *   → { version, sections: [{ id, label, items: [{ label, value, source, topic }] }], assumptions, unresolved, acceptance, readyToBuild }
 */
export function buildSpec({ prompt, mode, type, answers = [], inferred = {}, features = [], plan = null }) {
  const v = (topic) => pick(answers, inferred, topic);
  const typeInfo = PRODUCT_TYPES[type] || PRODUCT_TYPES.OTHER;
  const featureLabels = features.map((f) => f.label || FEATURES[f.id]?.label || f.id);
  const signIn = v('auth');
  const noAccounts = /no sign-in/i.test(signIn.value || '');
  const launch = v('launch');
  const launchValues = answers.find((a) => a.topic === 'launch')?.values || [];

  const sections = [
    { id: 'overview', label: 'Overview & objective', items: [
      { label: 'Request', value: prompt.trim(), source: 'you' },
      item('Category', { value: typeInfo.label, source: plan?.source === 'agent' ? 'ai' : 'default' }),
      item('Business purpose', v('business')),
      item('What it offers', v('offer')),
      item('Success looks like', v('goals')),
      item('New or existing', v('existing')),
    ] },
    { id: 'audience', label: 'Audience & roles', items: [
      item('Primary users', v('users')),
      item('First thing they do', v('flows')),
      item('Roles', v('roles'), noAccounts ? 'None — no accounts' : undefined),
    ] },
    { id: 'pages', label: 'Pages & navigation', items: plan?.pages?.length
      ? [{ label: 'Screens', value: plan.pages.map((p) => p.name).join(', '), source: plan.source === 'agent' ? 'ai' : 'default' }]
      : [item('Main screen', v('frontend'), mode === 'frontend' ? 'Home, sections and contact' : 'Overview with the main list')] },
    { id: 'design', label: 'Design', items: [
      item('Look and feel', v('design')),
      item('Brand & references', v('brand')),
      item('Devices', v('technical'), 'Both, equally (responsive)'),
    ] },
    { id: 'features', label: 'Features & journeys', items: [
      { label: 'First release', value: featureLabels.join(', ') || '—', source: answers.some((a) => a.topic === 'features') ? 'you' : 'default', topic: 'features' },
      item('Background work', v('backend')),
    ] },
    { id: 'data', label: 'Data & API', items: plan?.dev
      ? [{ label: 'Records', value: plan.dev.entities.map((e) => e.name).join(', '), source: plan.source === 'agent' ? 'ai' : 'default' },
         { label: 'API routes', value: `${plan.dev.endpoints.length} REST endpoints`, source: plan.source === 'agent' ? 'ai' : 'default' }]
      : [item('Records', v('database'), mode === 'frontend' ? 'None — a website' : undefined)] },
    { id: 'auth', label: 'Sign-in & access', items: [item('Sign-in', signIn, mode === 'frontend' ? 'No sign-in needed' : undefined)] },
    { id: 'integrations', label: 'Integrations', items: [item('Outside services', v('apis'), 'None yet')] },
    { id: 'deployment', label: 'Deployment', items: [item('Hosting', v('deployment'), 'Aakaar Cloud (recommended)'), item('Expected scale', v('scale'))] },
    { id: 'seo', label: 'SEO', items: [
      { label: 'SEO', value: launchValues.includes('seo_schedule') ? 'Initial audit + regular checks (Maintenance IO)' : launchValues.includes('seo_audit') || features.some((f) => f.id === 'seo') ? 'Initial audit after launch' : 'Not requested', source: launch.value ? launch.source : 'default', topic: 'launch' },
    ] },
    { id: 'maintenance', label: 'Maintenance & monitoring', items: [
      { label: 'After launch', value: launch.value || 'Uptime and error monitoring (Maintenance IO)', source: launch.value ? launch.source : 'default', topic: 'launch' },
    ] },
    { id: 'security', label: 'Security & accessibility', items: [
      { label: 'Security', value: noAccounts ? 'No accounts; inputs validated, no secrets in the browser' : 'Hashed passwords, sessions, role checks on the server, validated inputs', source: 'default' },
      { label: 'Accessibility', value: 'Keyboard and screen-reader friendly, sufficient contrast', source: 'default' },
      item('Constraints', v('constraints')),
    ] },
  ];

  const all = sections.flatMap((s) => s.items);
  const assumptions = all.filter((x) => x.source === 'description' || x.source === 'ai').map((x) => ({ label: x.label, value: x.value, source: x.source, topic: x.topic, evidence: x.evidence }));
  const unresolved = Object.entries(TOPIC_META)
    .filter(([t, m]) => m.required && !answers.some((a) => a.topic === t) && !inferred[t])
    .map(([t]) => ({ topic: t, label: TOPIC_LABEL[t] }));
  const flagged = answers.filter((a) => a.review).map((a) => ({ topic: a.topic, label: TOPIC_LABEL[a.topic] }));
  const acceptance = [
    ...featureLabels.slice(0, 8).map((f) => `${f} works end to end`),
    ...(v('flows').value ? [`“${v('flows').value}” takes the fewest steps`] : []),
    noAccounts ? 'Every page is public and loads without signing in' : 'Only signed-in people reach private screens',
    'Works on phones and computers',
  ];
  return {
    version: 1,
    sections,
    assumptions,
    unresolved,
    flagged,
    acceptance,
    // Straightforward: nothing required is missing, nothing to re-check, no assumptions → no confirmation step needed.
    readyToBuild: unresolved.length === 0 && flagged.length === 0,
    needsReview: unresolved.length > 0 || flagged.length > 0 || assumptions.length > 0,
  };
}

/** The spec as text, appended to the description sent to the Blueprint Agent (so it never re-asks). */
export function specText(spec) {
  const lines = [];
  for (const s of spec.sections) {
    for (const x of s.items) {
      if (x.source === 'missing' || x.label === 'Request') continue;
      const tag = x.source === 'description' ? ' (assumed from the description)' : x.source === 'ai' ? ' (chosen by the AI)' : x.source === 'default' ? ' (default)' : '';
      lines.push(`- ${s.label} · ${x.label}: ${x.value}${tag}`);
    }
  }
  return lines.join('\n');
}
