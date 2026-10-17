'use client';

// crewExplain — what Remy (monitoring, health, incidents, costs) and Bolt
// (projects, fixes, tasks) say when you hover something. The text is built
// where the data is, from the real component / project / metric, and put on
// the element as data attributes:
//
//   <li {...explain('miso', `comp-${c.id}`, componentText(c, def))}>
//
// The mascot reads the closest [data-explain] under the pointer.

export function explain(by, id, text) {
  return text ? { 'data-explain': id, 'data-explain-by': by, 'data-explain-text': text } : {};
}

export function findExplain(target) {
  const el = target instanceof Element ? target.closest('[data-explain]') : null;
  if (!el) return null;
  return { el, id: el.getAttribute('data-explain'), by: el.getAttribute('data-explain-by') || 'miso', text: el.getAttribute('data-explain-text') || '' };
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function componentText(c, def) {
  const what = def?.purpose ? ` ${def.purpose}` : '';
  let now;
  if (!c.enabled) now = 'It’s paused — switch it back on to resume checks.';
  else if (c.status === 'failing') now = `It’s failing${c.consecutive_failures > 1 ? ` (${c.consecutive_failures} checks in a row)` : ''}: ${c.last?.summary || c.status_detail || 'see its history'}. My diagnosis is in Incidents.`;
  else if (c.status === 'passing') now = `All good: ${c.last?.summary || 'passing'}.`;
  else now = c.status_detail ? `${c.status_detail}.` : 'Waiting for its first check.';
  return `${c.name} —${what} ${now}`;
}

export function definitionText(d, count) {
  if (!d.available) return `${d.name}: ${d.reason}`;
  return `${d.name}: ${d.purpose} ${count ? `You already run ${plural(count, 'of these', 'of these')} — you can add another with different settings.` : 'Click + and I’ll show its settings before anything runs.'}`;
}

export function projectText(p) {
  const health = { healthy: 'healthy', warning: 'showing warnings', critical: 'critical', paused: 'paused', not_connected: 'not checked yet' }[p.active === false && p.components ? 'paused' : p.health] || p.health;
  const bits = [`${p.name} is ${health}`];
  if (p.open_incidents) bits.push(`${plural(p.open_incidents, 'open incident')}`);
  if (p.approvals_pending) bits.push(`${plural(p.approvals_pending, 'repair')} waiting for approval`);
  bits.push(p.components ? `${plural(p.components, 'component')} watching it` : 'nothing monitoring it yet');
  return `${bits.join(' · ')}.${p.source === 'deployer' ? ' It’s deployed with Deployer.io, so I can build fixes for it on a preview.' : ' It’s hosted elsewhere — I can advise, but I can’t change its code.'}`;
}

export const TAB_TEXT = {
  overview: ['miso', 'Overview: your dashboard. Customise which widgets show — widgets only display data, they never install monitoring.'],
  usage: ['miso', 'API Usage: calls, errors, 429s, tokens and spend across your AI and API providers — with budgets and month-end forecasts.'],
  infra: ['miso', 'Infrastructure: hosting usage, our measured response times, and the bills you record — estimates are always labelled.'],
  incidents: ['miso', 'Incidents: every problem I’ve detected, with the evidence and my diagnosis — facts first, then likely causes.'],
  fix: ['bolt', 'Fix Center: safe, allow-listed actions like rechecks and rollbacks. Risky ones wait for an admin’s approval, and I run them.'],
  tasks: ['bolt', 'Bolt & Remy: Remy hands me findings, I propose an approach, build it on a preview, run my quality gate, and publish only with approval.'],
  commerce: ['miso', 'E-commerce: low stock, missing prices and checkout failures — I only read your store, never change it.'],
  seo: ['miso', 'SEO: scheduled and on-demand audits of your public pages — every issue with its evidence and my diagnosis. I only recommend; fixes go through Bolt with your approval.'],
  components: ['miso', 'Monitoring: the components that watch this project. Each one has its own settings and schedule.'],
  reports: ['miso', 'Reports: a daily or weekly summary of availability, incidents, repairs and API spend — sent to your channels if you like.'],
  notifications: ['miso', 'Alerts: where I send problems — email, Slack, Teams or webhooks — with quiet hours and escalation.'],
  integrations: ['miso', 'Integrations: what’s actually connected for this project, read from its real configuration.'],
  activity: ['miso', 'Activity: the audit log — every change, approval and repair, with who did it.'],
  settings: ['miso', 'Settings: the project’s address, team and roles, policies and maintenance windows.'],
};

export const WIDGET_TEXT = {
  uptime: 'Availability & response time: each bar is one period — green up, amber partly down, red down. The line is response time.',
  incidents: 'Recent incidents: the latest problems I detected, newest first. Click one for the evidence and diagnosis.',
  approvals: 'Waiting for approval: repairs that only run once an admin approves them — Bolt executes them after that.',
  activity: 'Recent activity: who changed what, and every check result that mattered.',
  components: 'Component status: how many of your monitoring components pass, fail or haven’t run yet.',
  api_spend: 'API spend & budget: today and this month — reported where providers send costs, estimated from tokens otherwise.',
  api_traffic: 'API requests & errors: calls to your AI and API providers over 24 hours; red is failed calls.',
  releases: 'Releases from Deployer.io: incidents that started right after a release are linked to it.',
  infrastructure: 'Hosting usage & cost: measured usage, bills you recorded, and labelled estimates — never mixed up.',
  store: 'Store alerts: low stock, missing prices and checkout failures from your store.',
  jobs: 'Job heartbeats: your cron jobs and workers check in — I tell you when one stops.',
  certificates: 'Certificates & domain: TLS certificate and domain registration expiry, before they lapse.',
  frontend: 'Frontend errors: JavaScript errors and Web Vitals from real visitors’ browsers.',
  database: 'Database health: latency, connection pool and storage, as your app reports them.',
  servers: 'Server metrics: CPU, memory, disk and load from your servers.',
  vulnerabilities: 'Vulnerable packages: known security issues in your dependencies, with the version that fixes them.',
  setup: 'Setup checklist: what’s connected for this project, and what’s still missing.',
};

export const METRIC_TEXT = {
  uptime: (o, range) => `Uptime: the share of website checks that succeeded in the last ${range}${o.checks_in_range ? ` — ${plural(o.checks_in_range, 'check')} so far` : ' — no checks yet'}.`,
  response: (o) => `Response time: the average for your pages${o.p95_ms ? `; p95 means 95% of checks were faster than ${o.p95_ms} ms` : ''}. Slower than usual and I’ll say so.`,
  errors: () => 'Error rate: the share of website and API checks that failed. One bad check is retried before I count it.',
  incidents: (o) => (o.incidents.open ? `${plural(o.incidents.open, 'incident')} open — click to see the evidence and my diagnosis.` : 'No open incidents. When something breaks, it shows up here first.'),
  approvals: (o) => (o.approvals_pending ? `${plural(o.approvals_pending, 'repair')} waiting for an admin — Bolt only runs it after approval.` : 'Nothing waiting for approval.'),
  components: (o) => `${o.components.passing} of ${o.components.total} components passing${o.components.failing ? `, ${o.components.failing} failing` : ''}. Click to manage them.`,
};
