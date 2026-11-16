'use client';

/**
 * Blueprint.io logic
 * ----------------------------------------
 * Feeds the Blueprint.io panel:
 *
 *  1. Quick preview (instant, in the browser, free): guesses the product
 *     type from keywords, recommends features and a stack as you type.
 *  2. Blueprint Agent (API server, Gemini):
 *       POST /api/v1/app/blueprint/generate  → pages, data, API, database
 *       POST /api/v1/app/blueprint/followups → short follow-up questions
 *     It starts by itself once the description is written, asks a few
 *     follow-up questions, and re-plans after each answer.
 *
 * Features come from the product type plus the answers; the stack is the
 * backend's base stack plus whatever those features need.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { authHeaders } from '@/lib/api';
import {
  SiAuth0,
  SiChartdotjs,
  SiCloudinary,
  SiExpress,
  SiJsonwebtokens,
  SiMapbox,
  SiMeilisearch,
  SiNodedotjs,
  SiPostgresql,
  SiPrisma,
  SiReact,
  SiRedis,
  SiResend,
  SiSocketdotio,
  SiStripe,
  SiTailwindcss,
  SiTypescript,
  SiZod,
} from 'react-icons/si';
import {
  Bell,
  CalendarCheck,
  CalendarDays,
  ChartColumn,
  ClipboardList,
  CreditCard,
  Database,
  Globe,
  KeyRound,
  Languages,
  LayoutDashboard,
  Mail,
  MapPin,
  MessageCircle,
  Newspaper,
  Package,
  Radio,
  Repeat,
  Search,
  Send,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
  Star,
  Store,
  Truck,
  Upload,
  UserRound,
  Users,
  Zap,
} from 'lucide-react';
import { loadProject, saveProject } from '@/lib/project';
import {
  MAX_QUESTIONS,
  applicableTopics,
  assess,
  delegatedChoice,
  discoveryContext,
  inferFromPrompt,
  nextTopicByImpact,
  questionModel,
  reconcile,
  validQuestion,
} from './discovery';
import { buildPlan } from './plan';
import { buildSpec, specText } from './spec';

// ─── Product types ──────────────────────────────────────────────────
// Keys match the Blueprint Agent's SystemType enum, plus CONTENT_SITE for
// the quick preview of plain websites (portfolios, blogs, landing pages).
export const PRODUCT_TYPES = {
  MARKETPLACE: {
    label: 'Online marketplace',
    blurb: 'Buyers and sellers meet in one place — listings, orders and payouts between people.',
    Icon: Store,
    words: /marketplace|buyers? and sellers?|sellers|vendors|listings?|freelanc|rent out|two[- ]sided|peer[- ]to[- ]peer/,
  },
  E_COMMERCE: {
    label: 'Online store',
    blurb: 'Your own shop — products, a cart, checkout and orders.',
    Icon: ShoppingCart,
    words: /e-?commerce|shop|store|products?|cart|checkout|merch|catalog/,
  },
  BOOKING_SYSTEM: {
    label: 'Booking system',
    blurb: 'People pick a time and reserve it — schedules, bookings and reminders.',
    Icon: CalendarCheck,
    words: /book(ing)?s?\b|reservations?|appointments?|schedul|time ?slots?|classes/,
  },
  SAAS_DASHBOARD: {
    label: 'Dashboard / SaaS',
    blurb: 'An app people sign into to see numbers, charts and manage their data.',
    Icon: LayoutDashboard,
    words: /dashboard|saas|analytics|charts?|metrics|reports?|admin panel|kpi/,
  },
  SOCIAL_PLATFORM: {
    label: 'Social platform',
    blurb: 'A community — profiles, posts, comments and following each other.',
    Icon: Users,
    words: /social|community|followers?|feed|profiles?|forum|comments|likes/,
  },
  REAL_TIME: {
    label: 'Real-time app',
    blurb: 'Things update live — chat, notifications or collaboration.',
    Icon: Zap,
    // "messaging", not "message": a contact form's message field is not chat
    words: /chat|real[- ]?time|live updates?|messaging|direct messages?|in-app messages?|notifications?|multiplayer|collaborat/,
  },
  LOGISTICS: {
    label: 'Delivery & logistics',
    blurb: 'Moving things around — orders, drivers, routes and tracking.',
    Icon: Truck,
    words: /deliver(y|ies)|shipping|fleet|tracking|logistics|courier|warehouse|drivers?|routes?/,
  },
  FORM_HEAVY: {
    label: 'Forms & applications',
    blurb: 'Collecting information — sign-ups, surveys, applications and reviews of them.',
    Icon: ClipboardList,
    // a contact or booking form on a site doesn't make it a forms product
    words: /(?<!contact |reservation |booking |sign-up |signup )forms?\b|surveys?|questionnaires?|registrations?|intake|job applications?|grant applications?/,
  },
  CONTENT_SITE: {
    label: 'Website',
    blurb: 'Pages people read and browse — about you, your work or your business.',
    Icon: Globe,
    words: /portfolio|blog|landing|restaurant|agency|personal site|website/,
  },
  CRUD_APP: {
    label: 'Data app',
    blurb: 'A simple app to add, edit and look through a list of things.',
    Icon: Database,
    // business tools people sign into, even when typed in "Website" mode
    words: /crud|\bcrm\b|\berp\b|customer management|leads? (tracking|management)|inventory|tracker|manage|list of|internal tool|back[- ]?office/,
  },
  OTHER: {
    label: 'Custom product',
    blurb: 'Something of its own kind — the full blueprint will work out the details.',
    Icon: Sparkles,
    words: null,
  },
};

// Earlier types win ties (a marketplace mentions products too).
const TYPE_ORDER = [
  'MARKETPLACE',
  'LOGISTICS',
  'BOOKING_SYSTEM',
  'REAL_TIME',
  'SOCIAL_PLATFORM',
  'E_COMMERCE',
  'SAAS_DASHBOARD',
  'FORM_HEAVY',
  'CONTENT_SITE',
  'CRUD_APP',
];

// A picked template already says what kind of product this is. The built-in
// starters map directly; catalog templates by their category where it is
// unambiguous, otherwise by their own (well-written) description.
const STARTER_TYPES = {
  saas: 'CONTENT_SITE',
  ecommerce: 'E_COMMERCE',
  portfolio: 'CONTENT_SITE',
  blog: 'CONTENT_SITE',
  agency: 'CONTENT_SITE',
  restaurant: 'CONTENT_SITE',
  travel: 'BOOKING_SYSTEM',
  health: 'BOOKING_SYSTEM',
};
const CATEGORY_TYPES = {
  'Landing Pages': 'CONTENT_SITE',
  Portfolios: 'CONTENT_SITE',
  'Blogs & Content': 'CONTENT_SITE',
  'E-commerce Stores': 'E_COMMERCE',
  Marketplaces: 'MARKETPLACE',
  Community: 'SOCIAL_PLATFORM',
  'Admin Dashboards': 'SAAS_DASHBOARD',
  'Analytics & Data': 'SAAS_DASHBOARD',
};

export function typeForTemplate(template) {
  if (!template?.id) return null;
  if (STARTER_TYPES[template.id] && template.source !== 'catalog') return STARTER_TYPES[template.id];
  if (CATEGORY_TYPES[template.category]) return CATEGORY_TYPES[template.category];
  const text = [template.name, template.desc, template.prompt].filter(Boolean).join('. ');
  return text ? guessProductType(text, template.mode === 'frontend' ? 'frontend' : 'fullstack') : null;
}

export function guessProductType(text, mode, template = null) {
  // A template is a stronger signal than keywords in a description that may
  // still be the template's own text.
  const fromTemplate = template ? typeForTemplate(template) : null;
  if (fromTemplate) return fromTemplate;
  const t = (text || '').toLowerCase();
  let best = null;
  let bestScore = 0;
  for (const key of TYPE_ORDER) {
    const re = PRODUCT_TYPES[key].words;
    let hits = (t.match(new RegExp(re.source, 'g')) || []).length;
    // "Website" mode: a site that names what it is stays a site unless the
    // description clearly says otherwise.
    if (key === 'CONTENT_SITE' && mode === 'frontend' && hits > 0) hits += 1;
    if (hits > bestScore) {
      best = key;
      bestScore = hits;
    }
  }
  if (best) return best;
  return mode === 'frontend' ? 'CONTENT_SITE' : 'CRUD_APP';
}

// ─── Features ───────────────────────────────────────────────────────
// Product features the blueprint can include. Ids match the backend's
// follow-up vocabulary (API-Server agents/blueprint/followup_questions.py
// FEATURES). `tech` lists what each feature adds to the stack.
export const FEATURES = {
  user_accounts: { label: 'User accounts', Icon: UserRound, tech: ['jwt'] },
  social_login: { label: 'Sign in with Google', Icon: KeyRound, tech: ['auth0'] },
  roles_permissions: { label: 'Roles & permissions', Icon: ShieldCheck, tech: [] },
  payments: { label: 'Payments', Icon: CreditCard, tech: ['stripe'] },
  subscriptions: { label: 'Subscriptions', Icon: Repeat, tech: ['stripe'] },
  reviews: { label: 'Reviews & ratings', Icon: Star, tech: [] },
  search_filters: { label: 'Search & filters', Icon: Search, tech: ['meilisearch'] },
  notifications: { label: 'Notifications', Icon: Bell, tech: ['resend'] },
  email: { label: 'Emails', Icon: Mail, tech: ['resend'] },
  messaging: { label: 'Messaging', Icon: MessageCircle, tech: ['socketio'] },
  realtime_updates: { label: 'Live updates', Icon: Radio, tech: ['socketio', 'redis'] },
  admin_dashboard: { label: 'Admin dashboard', Icon: LayoutDashboard, tech: [] },
  analytics: { label: 'Analytics & charts', Icon: ChartColumn, tech: ['chartjs'] },
  file_uploads: { label: 'Photo & file uploads', Icon: Upload, tech: ['cloudinary'] },
  maps: { label: 'Maps & locations', Icon: MapPin, tech: ['mapbox'] },
  calendar_booking: { label: 'Calendar & booking', Icon: CalendarDays, tech: [] },
  multi_language: { label: 'Multiple languages', Icon: Languages, tech: ['i18n'] },
  seo: { label: 'Found on Google (SEO)', Icon: Globe, tech: [] },
  blog_cms: { label: 'Blog / articles', Icon: Newspaper, tech: [] },
  contact_form: { label: 'Contact form', Icon: Send, tech: ['zod'] },
  newsletter: { label: 'Newsletter sign-up', Icon: Mail, tech: ['resend'] },
  inventory: { label: 'Stock tracking', Icon: Package, tech: [] },
  shipping: { label: 'Shipping & delivery', Icon: Truck, tech: [] },
};

// What we'd recommend for each product type before any answers.
const RECOMMENDED = {
  MARKETPLACE: ['user_accounts', 'roles_permissions', 'search_filters', 'payments', 'reviews', 'messaging', 'admin_dashboard'],
  E_COMMERCE: ['user_accounts', 'search_filters', 'payments', 'inventory', 'shipping', 'reviews', 'email', 'admin_dashboard'],
  BOOKING_SYSTEM: ['user_accounts', 'calendar_booking', 'payments', 'notifications', 'admin_dashboard'],
  SAAS_DASHBOARD: ['user_accounts', 'subscriptions', 'analytics', 'roles_permissions', 'email', 'admin_dashboard'],
  SOCIAL_PLATFORM: ['user_accounts', 'file_uploads', 'notifications', 'messaging', 'search_filters', 'admin_dashboard'],
  REAL_TIME: ['user_accounts', 'realtime_updates', 'messaging', 'notifications'],
  LOGISTICS: ['user_accounts', 'roles_permissions', 'maps', 'realtime_updates', 'notifications', 'admin_dashboard'],
  FORM_HEAVY: ['contact_form', 'file_uploads', 'email', 'admin_dashboard', 'analytics'],
  CONTENT_SITE: ['seo', 'contact_form', 'newsletter'],
  CRUD_APP: ['user_accounts', 'search_filters', 'admin_dashboard'],
  OTHER: ['user_accounts'],
};

/**
 * Features for this product: the type's recommendations, then whatever the
 * answers switched on, minus what they switched off. Each item says where
 * it came from ('recommended' or 'answer').
 */
export function featuresFor(type, answers) {
  const on = new Map((RECOMMENDED[type] || RECOMMENDED.OTHER).map((f) => [f, 'recommended']));
  for (const a of answers) {
    for (const f of a.features_off || []) on.delete(f);
    for (const f of a.features_on || []) if (FEATURES[f]) on.set(f, 'answer');
  }
  return [...on].map(([id, source]) => ({ id, source, ...FEATURES[id] }));
}

// ─── Tech stack ─────────────────────────────────────────────────────
const TECH = {
  react: { name: 'React', role: 'Screens', about: 'Builds the screens people see', Icon: SiReact, color: '#61DAFB' },
  typescript: { name: 'TypeScript', role: 'Type safety', about: 'Catches mistakes before they reach users', Icon: SiTypescript, color: '#3178C6' },
  tailwind: { name: 'Tailwind CSS', role: 'Styling', about: 'Styles the design', Icon: SiTailwindcss, color: '#38BDF8' },
  node: { name: 'Node.js', role: 'Server', about: 'Runs the server', Icon: SiNodedotjs, color: '#5FA04E' },
  express: { name: 'Express', role: 'API routes', about: 'Handles requests from the app', Icon: SiExpress, color: '#FFFFFF' },
  prisma: { name: 'Prisma', role: 'Database', about: 'Talks to the database safely', Icon: SiPrisma, color: '#FFFFFF' },
  postgres: { name: 'PostgreSQL', role: 'Stores data', about: 'Stores your data', Icon: SiPostgresql, color: '#6A9BD8' },
  jwt: { name: 'JWT', role: 'Secure sign-in', about: 'Keeps sign-ins secure', Icon: SiJsonwebtokens, color: '#FB015B' },
  stripe: { name: 'Stripe', role: 'Payments', about: 'Takes card payments, plans and payouts', Icon: SiStripe, color: '#8A84FF' },
  socketio: { name: 'Socket.IO', role: 'Live updates', about: 'Pushes updates to people instantly', Icon: SiSocketdotio, color: '#FFFFFF' },
  redis: { name: 'Redis', role: 'Fast cache', about: 'Keeps busy data fast', Icon: SiRedis, color: '#FF4438' },
  mapbox: { name: 'Mapbox', role: 'Maps', about: 'Maps, routes and live tracking', Icon: SiMapbox, color: '#FFFFFF' },
  chartjs: { name: 'Chart.js', role: 'Charts', about: 'Draws charts and graphs', Icon: SiChartdotjs, color: '#FF6384' },
  zod: { name: 'Zod', role: 'Form checks', about: 'Checks what people type into forms', Icon: SiZod, color: '#5A8FE0' },
  cloudinary: { name: 'Cloudinary', role: 'Uploads', about: 'Stores and resizes photos and files', Icon: SiCloudinary, color: '#6C8CFF' },
  resend: { name: 'Resend', role: 'Emails', about: 'Sends emails and notifications', Icon: SiResend, color: '#FFFFFF' },
  meilisearch: { name: 'Meilisearch', role: 'Search', about: 'Fast search with filters and typos forgiven', Icon: SiMeilisearch, color: '#FF5CAA' },
  auth0: { name: 'Auth0', role: 'Social sign-in', about: 'Sign in with Google and others', Icon: SiAuth0, color: '#FFFFFF' },
  i18n: { name: 'i18next', role: 'Translations', about: 'Shows the app in several languages', Icon: Languages, color: '#26A69A' },
};

// Tech that only makes sense with a server.
const SERVER_ONLY = new Set(['jwt', 'socketio', 'redis', 'meilisearch', 'auth0', 'stripe', 'resend']);

// Base stack mirrors the Blueprint Agent's TechStack defaults
// (React + TypeScript + Tailwind, Express + Prisma, PostgreSQL, JWT); the
// features add the rest. A website on its own skips server-only tools.
export function stackFor(mode, features) {
  const keys = [];
  if (mode !== 'backend') keys.push('react', 'typescript', 'tailwind');
  if (mode !== 'frontend') keys.push('node', 'express', 'prisma', 'postgres', 'jwt');
  if (mode === 'backend') keys.push('typescript');
  for (const f of features) {
    for (const t of f.tech) {
      if (mode === 'frontend' && SERVER_ONLY.has(t)) continue;
      if (!keys.includes(t)) keys.push(t);
    }
  }
  return keys.map((k) => ({ id: k, ...TECH[k] }));
}

// ─── Overview text ──────────────────────────────────────────────────
const article = (word) => (/^[aeiou]/i.test(word) ? 'An' : 'A');

function listNames(names, max = 4) {
  const shown = names.slice(0, max);
  const rest = names.length - shown.length;
  if (rest > 0) return `${shown.join(', ')} and ${rest} more`;
  if (shown.length < 2) return shown.join('');
  return `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}`;
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// Splits "CustomerOrder" into "customer order" for plain reading.
const humanise = (name) => name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();

function featureSentence(features) {
  if (!features.length) return '';
  return `Key features: ${listNames(features.map((f) => f.label.toLowerCase()), 5)}.`;
}

export function quickOverview(type, sections, features, mode) {
  const t = PRODUCT_TYPES[type];
  const parts = [`${article(t.label)} ${t.label.toLowerCase()}.`];
  if (mode !== 'backend' && sections.length) {
    parts.push(`Its pages will include ${listNames(sections.map((s) => s.toLowerCase()))}.`);
  }
  parts.push(featureSentence(features));
  return parts.filter(Boolean).join(' ');
}

export function aiOverview(bp, features) {
  const t = PRODUCT_TYPES[bp.type] || PRODUCT_TYPES.OTHER;
  const core = bp.entities.filter((e) => !e.isJoin).map((e) => humanise(e.name));
  const sentences = [
    `${article(t.label)} ${t.label.toLowerCase()} built around ${plural(core.length, 'kind')} of data` +
      (core.length ? ` — ${listNames(core)}` : '') +
      '.',
    `It plans ${plural(bp.pages.length, 'page')}, ${plural(bp.endpoints.length, 'API route')} and ${plural(bp.tables.length, 'database table')}.`,
    featureSentence(features),
  ];
  if (bp.roles.length) {
    sentences.push(`People sign in securely, with roles for ${listNames(bp.roles.map((r) => r.toLowerCase()))}.`);
  }
  return sentences.filter(Boolean).join(' ');
}

// The description sent to the agent and to generation: the person's own
// words plus their answers, so every later step sees the extra context.
// Assumptions read from the description and "AI decided" answers are tagged,
// so the Blueprint Agent never takes them for something the person said.
export function withAnswers(prompt, answers, inferred = {}) {
  const text = prompt.trim();
  const useful = answers.filter((a) => a.answer);
  const assumed = Object.values(inferred).filter((x) => !answers.some((a) => a.topic === x.topic));
  if (!useful.length && !assumed.length) return text;
  const lines = [
    ...useful.map((a) => `- ${a.question} ${a.answer}${a.delegated ? ' (chosen by the AI on the person’s behalf)' : ''}`),
    ...assumed.map((x) => `- ${x.question} ${x.answer} (assumed from the description — not confirmed)`),
  ];
  return `${text}\n\nMore details:\n${lines.join('\n')}`;
}

// ─── Blueprint Agent calls ──────────────────────────────────────────
const API_BASE = () => process.env.NEXT_PUBLIC_API_BASE_URL || 'http://localhost:8000';
const BLUEPRINT_PATH = process.env.NEXT_PUBLIC_API_BLUEPRINT || '/api/v1/app/blueprint/generate';
const FOLLOWUPS_PATH = process.env.NEXT_PUBLIC_API_BLUEPRINT_FOLLOWUPS || '/api/v1/app/blueprint/followups';

async function postJSON(path, payload, signal) {
  const res = await fetch(`${API_BASE()}${path}`, {
    method: 'POST',
    // The planner spends model credits, so the API needs the signed-in user.
    headers: authHeaders(),
    body: JSON.stringify(payload),
    signal,
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw Object.assign(new Error('agent'), { status: res.status, body });
  return body;
}

// Maps the API's BlueprintJSON onto the few fields the panel shows.
function normalise(json) {
  const b = json.blueprint || {};
  const endpoints = Array.isArray(b.api_endpoints?.endpoints) ? b.api_endpoints.endpoints : [];
  return {
    id: b.blueprint_id,
    type: PRODUCT_TYPES[b.system_type] ? b.system_type : 'OTHER',
    confidence: typeof b.confidence === 'number' ? b.confidence : null,
    entities: (b.entities || []).map((e) => ({
      name: e.name,
      isJoin: e.is_core === false,
      implied: !!e.is_implied,
      fields: (e.attributes || []).map((a) => a.name),
    })),
    pages: (b.pages || []).map((p) => ({ name: p.name, path: p.path, auth: p.auth_required !== false, kind: p.page_type })),
    endpoints: endpoints.map((ep) => ({ method: ep.method, path: ep.path, description: ep.description, auth: ep.auth_required !== false })),
    tables: (b.db_tables || []).map((t) => ({ name: t.table_name, columns: (t.columns || []).map((c) => c.name) })),
    roles: b.auth_model?.roles || [],
    raw: b,
  };
}

function friendlyAgentError(err) {
  if (err.status == null) return 'We couldn’t reach the Blueprint AI. Check your connection and try again.';
  if (err.status === 401) return 'Sign in to let the Blueprint AI plan this for you.';
  if (err.status === 402 || err.status === 429) return err.body?.detail || 'The Blueprint AI is paused for your account right now.';
  if (err.status === 503) return 'The Blueprint AI is busy or unavailable right now. Try again in a minute.';
  if (err.status === 422) return 'The Blueprint AI couldn’t make a complete plan from this. Try adding a little more detail.';
  const detail = err.body?.detail;
  if (typeof detail === 'string' && detail.length < 160) return detail;
  return 'Something went wrong while analysing. Try again in a minute.';
}

// Start the agent automatically once the description has some substance
// and the person has paused typing.
const AUTO_MIN_CHARS = 30;
const AUTO_DELAY_MS = 1800;
const QUESTION_TIMEOUT_MS = 6000;

const SERVER_FEATURES = ['user_accounts', 'payments', 'subscriptions', 'messaging', 'realtime_updates'];

// The final analysis shows its steps for at least this long, so the plan
// never appears to come from nowhere.
export const PLAN_STEPS = ['Reading your answers', 'Mapping requirements', 'Designing the architecture', 'Planning the roadmap'];
const PLAN_MIN_MS = 2600;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// One answer to a discovery question. Multi-choice answers switch on what
// was picked and switch off what was offered but left out.
function makeAnswer(question, option, customText, picked) {
  const base = { id: question.id, topic: question.topic, question: question.question, source: question.source };
  if (customText) return { ...base, answer: customText.trim(), values: [], custom: true, features_on: [], features_off: [] };
  if (picked) {
    const chosen = question.options.filter((o) => picked.includes(o.label));
    const on = [...new Set(chosen.flatMap((o) => o.features_on))];
    const off = [
      ...new Set(
        question.options
          .filter((o) => !picked.includes(o.label))
          .flatMap((o) => o.features_on)
          .filter((f) => !on.includes(f))
      ),
    ];
    return {
      ...base,
      answer: chosen.length ? chosen.map((o) => o.label).join(', ') : 'None of these',
      values: chosen.map((o) => o.value || o.label),
      features_on: on,
      features_off: off,
    };
  }
  return {
    ...base,
    answer: option.label,
    values: [option.value || option.label],
    features_on: option.features_on || [],
    features_off: option.features_off || [],
  };
}

// What the description settles, minus the topics the person has answered themselves.
export function activeInferred(prompt, mode, type, answers) {
  const base = discoveryContext({ prompt, mode, type, answers: [] });
  const all = inferFromPrompt(base);
  for (const a of answers) delete all[a.topic];
  return all;
}

/**
 * useBlueprintSession(prompt, mode, template)
 * ----------------------------------------
 * The whole Blueprint.io conversation:
 *  1. Analyse once the description is written (or on demand).
 *  2. Discovery — one question at a time across the architect's topics
 *     (business, users, features, flows, auth, roles, data, frontend,
 *     design, integrations, backend, technical, goals, scale, deployment,
 *     constraints). The Blueprint Agent writes each question when the API
 *     is up; the built-in engine otherwise. Features update per answer.
 *  3. Final analysis — re-runs the agent with every answer, then builds the
 *     structured plan. Only a ready plan unlocks Canvas.io.
 */
export function useBlueprintSession(prompt, mode, template = null) {
  const [bp, setBp] = useState({ status: 'idle', data: null, error: '', forPrompt: '' });
  const [current, setCurrent] = useState(null);
  const [qStatus, setQStatus] = useState('idle'); // idle | loading | ready | done
  const [answers, setAnswers] = useState([]);
  const [skipped, setSkipped] = useState([]);
  const [plan, setPlan] = useState({ status: 'idle', data: null, step: 0 }); // idle | analysing | ready | stale
  const [editing, setEditing] = useState(null); // topic being edited
  const [dropped, setDropped] = useState([]); // answers removed because an earlier answer changed
  const [approval, setApproval] = useState({ status: 'none' }); // none | approved | stale — the reviewed spec
  const asked = useRef(0); // questions asked this session (bounded by MAX_QUESTIONS)
  const bpCtrl = useRef(null);
  const qCtrl = useRef(null);
  const autoRan = useRef(false);
  const agentAsks = useRef(null); // null = untried, false = unreachable
  const latest = useRef({});
  latest.current = { ...latest.current, prompt, answers, skipped, bp, mode, template, current };
  const qStatusRef = useRef(qStatus);
  qStatusRef.current = qStatus;

  useEffect(
    () => () => {
      bpCtrl.current?.abort();
      qCtrl.current?.abort();
    },
    []
  );

  // ─── Discovery: pick and ask the next question ─────────────────────
  const askNext = useCallback(async (answered, skippedTopics) => {
    const { bp: b, prompt: text, mode: m } = latest.current;
    const type = b.data ? b.data.type : guessProductType(text, m, latest.current.template);
    const inferredNow = activeInferred(text, m, type, answered);
    const ctx = discoveryContext({ prompt: text, mode: m, type, answers: [...answered, ...Object.values(inferredNow)] });
    const covered = new Set([...answered.map((a) => a.topic), ...skippedTopics, ...Object.keys(inferredNow)]);
    const topic = asked.current >= MAX_QUESTIONS ? null : nextTopicByImpact(ctx, covered);
    qCtrl.current?.abort();
    if (!topic) {
      setCurrent(null);
      setQStatus('done');
      return;
    }
    const ctrl = new AbortController();
    qCtrl.current = ctrl;
    qStatusRef.current = 'loading';
    setQStatus('loading');

    let q = null;
    let timedOut = false;
    if (agentAsks.current !== false) {
      const timeout = setTimeout(() => {
        timedOut = true;
        ctrl.abort();
      }, QUESTION_TIMEOUT_MS);
      try {
        const body = await postJSON(
          FOLLOWUPS_PATH,
          {
            description: withAnswers(text, answered, inferredNow),
            system_type: type,
            entities: b.data ? b.data.entities.map((e) => e.name) : [],
            answered: answered.map((a) => ({ id: a.id, question: a.question, answer: a.answer })),
            focus_topics: [topic],
            limit: 1,
          },
          ctrl.signal
        );
        if (ctrl.signal.aborted || qCtrl.current !== ctrl) return;
        const first = Array.isArray(body?.questions) ? body.questions[0] : null;
        if (validQuestion(first)) {
          // The agent's wording and options; the engine's structure (stage, required, dependencies).
          const model = questionModel(topic, ctx, 'asked');
          q = { ...model, ...first, question_id: topic, id: topic, topic, why: first.why || model?.why, purpose: first.why || model?.purpose, source: 'agent' };
          agentAsks.current = true;
        } else if (first) {
          console.warn('[blueprint] the agent returned an unusable question; using the built-in one');
        }
      } catch (err) {
        if (ctrl.signal.aborted && !timedOut) return;
        console.warn('[blueprint] agent questions unavailable, using the built-in engine:', err.body || err);
        agentAsks.current = false;
      } finally {
        clearTimeout(timeout);
      }
    }
    if (qCtrl.current !== ctrl || (ctrl.signal.aborted && !timedOut)) return;
    if (!q) q = questionModel(topic, ctx, 'asked');
    if (q) asked.current += 1;
    setCurrent(q);
    setQStatus(q ? 'ready' : 'done');
  }, []);

  const analyse = useCallback(
    async (answersOverride) => {
      const { prompt: text, answers: currentAnswers } = latest.current;
      const base = text.trim();
      if (!base) return null;
      const used = answersOverride || currentAnswers;
      bpCtrl.current?.abort();
      const ctrl = new AbortController();
      bpCtrl.current = ctrl;
      setBp((s) => ({ ...s, status: 'loading', error: '' }));
      // Discovery must not wait for the full architecture request. Starting
      // it here also avoids leaving it in 'loading' and later checking for
      // 'idle', which previously prevented the first question from appearing.
      if (!answersOverride && qStatusRef.current === 'idle') {
        void askNext(used, latest.current.skipped);
      }
      let data = null;
      try {
        const { mode: m0, bp: b0 } = latest.current;
        const t0 = b0.data ? b0.data.type : guessProductType(base, m0, latest.current.template);
        const body = await postJSON(BLUEPRINT_PATH, { description: withAnswers(base, used, activeInferred(base, m0, t0, used)) }, ctrl.signal);
        if (!body?.blueprint) throw Object.assign(new Error('agent'), { status: 500, body });
        data = normalise(body);
        const next = { status: 'done', data, error: '', forPrompt: base };
        setBp(next);
        latest.current.bp = next;
      } catch (err) {
        if (err.name === 'AbortError') return null;
        // A warning, not an error: an offline API is an expected state.
        console.warn('[blueprint] analysis failed:', err.body || err);
        setBp((s) => ({ ...s, status: 'error', error: friendlyAgentError(err) }));
      }
      return data;
    },
    [askNext]
  );

  // 1. Auto-start once, after the person pauses on a real description.
  useEffect(() => {
    if (autoRan.current || prompt.trim().length < AUTO_MIN_CHARS) return undefined;
    const t = setTimeout(() => {
      if (autoRan.current) return;
      autoRan.current = true;
      analyse();
    }, AUTO_DELAY_MS);
    return () => clearTimeout(t);
  }, [prompt, analyse]);

  // Cleared description → start over.
  useEffect(() => {
    if (prompt.trim()) return;
    bpCtrl.current?.abort();
    qCtrl.current?.abort();
    autoRan.current = false;
    setBp({ status: 'idle', data: null, error: '', forPrompt: '' });
    setCurrent(null);
    setQStatus('idle');
    setAnswers([]);
    setSkipped([]);
    setPlan({ status: 'idle', data: null, step: 0 });
    setEditing(null);
    setDropped([]);
    setApproval({ status: 'none' });
    asked.current = 0;
  }, [prompt]);

  // Anything that changes the answers makes a finished plan out of date.
  const markStale = () => {
    setPlan((p) => (p.status === 'ready' ? { ...p, status: 'stale' } : p));
    setApproval((x) => (x.status === 'approved' ? { ...x, status: 'stale' } : x));
  };

  // Record an answer, then re-check the answers that depend on it.
  const record = (entry) => {
    const { prompt: text, mode: m, bp: b } = latest.current;
    const type = b.data ? b.data.type : guessProductType(text, m, latest.current.template);
    const merged = [...latest.current.answers.filter((a) => a.topic !== entry.topic), entry];
    const ctx = discoveryContext({ prompt: text, mode: m, type, answers: merged });
    const r = reconcile(ctx, merged, entry.topic);
    setAnswers(r.answers);
    if (r.dropped.length) setDropped((d) => [...d, ...r.dropped]);
    setEditing(null);
    markStale();
    return r.answers;
  };

  // 2. Each answer: record it and move on to the next topic.
  const answer = useCallback(
    (question, option, customText, picked) => {
      const entry = { ...makeAnswer(question, option, customText, picked), stage: question.category, ...(question.delegate ? { delegated: true } : {}) };
      const next = record(entry);
      autoRan.current = true;
      askNext(next, latest.current.skipped.filter((t) => t !== entry.topic));
    },
    [askNext]
  );

  // "Not sure — choose for me": the recommended choice, recorded as the AI's decision.
  const delegate = useCallback(() => {
    const q = latest.current.current;
    if (!q || q.delegable === false) return;
    const { option, picked } = delegatedChoice(q);
    answer({ ...q, delegate: true }, option, null, picked);
  }, [answer]);

  // Edit an earlier answer (or an assumption): ask that question again, previous answer pre-selected.
  const edit = useCallback(
    (topic) => {
      const { prompt: text, mode: m, bp: b, answers: answered } = latest.current;
      const type = b.data ? b.data.type : guessProductType(text, m, latest.current.template);
      const ctx = discoveryContext({ prompt: text, mode: m, type, answers: answered.filter((a) => a.topic !== topic) });
      const q = questionModel(topic, ctx, 'editing');
      if (!q) return;
      const prev = answered.find((a) => a.topic === topic);
      if (prev && q.multi) q.options = q.options.map((o) => ({ ...o, selected: prev.answer.split(', ').includes(o.label) }));
      qCtrl.current?.abort();
      setEditing(topic);
      setCurrent({ ...q, editing: true, previous: prev?.answer || activeInferred(text, m, type, answered)[topic]?.answer || null });
      setQStatus('ready');
    },
    []
  );

  // Back: re-open the most recent answer.
  const back = useCallback(() => {
    const last = latest.current.answers[latest.current.answers.length - 1];
    if (last) edit(last.topic);
  }, [edit]);

  const cancelEdit = useCallback(() => {
    setEditing(null);
    askNext(latest.current.answers, latest.current.skipped);
  }, [askNext]);

  // An assumption read from the description, confirmed as it is.
  const confirmInferred = useCallback(
    (topic) => {
      const { prompt: text, mode: m, bp: b, answers: answered } = latest.current;
      const type = b.data ? b.data.type : guessProductType(text, m, latest.current.template);
      const x = activeInferred(text, m, type, answered)[topic];
      if (!x) return;
      record({ id: topic, topic, question: x.question, answer: x.answer, values: x.values, features_on: x.features_on, features_off: x.features_off, confirmed: true, source: 'description' });
    },
    []
  );

  const skip = useCallback(() => {
    const topic = latest.current.current?.topic;
    const nextSkipped = topic ? [...latest.current.skipped, topic] : latest.current.skipped;
    setSkipped(nextSkipped);
    askNext(latest.current.answers, nextSkipped);
  }, [askNext]);

  const removeAnswer = useCallback(
    (topic) => {
      const next = latest.current.answers.filter((a) => a.topic !== topic);
      setAnswers(next);
      setEditing((e) => (e === topic ? null : e));
      markStale();
      if (qStatusRef.current === 'done') askNext(next, latest.current.skipped);
    },
    [askNext]
  );

  // Bring back the skipped topics.
  const askMore = useCallback(() => {
    setSkipped([]);
    askNext(latest.current.answers, []);
  }, [askNext]);

  // Starts the discovery now (the description was sent before the
  // auto-start kicked in).
  const start = useCallback(() => {
    autoRan.current = true;
    if (qStatusRef.current === 'idle') analyse();
  }, [analyse]);

  // Coming back to Build.io from Canvas.io or Code: pick the conversation
  // and the plan up where they were.
  const restore = useCallback(
    (saved) => {
      const d = saved?.discovery;
      const restored = (d?.answers || saved?.answers || []).map((x) => ({ features_on: [], features_off: [], values: [], ...x, id: x.topic }));
      if (!restored.length && !saved?.plan && !d) return;
      autoRan.current = true;
      setAnswers(restored);
      setSkipped(d?.skipped || []);
      setApproval(d?.approval || { status: 'none' });
      asked.current = d?.asked || restored.length;
      latest.current = { ...latest.current, answers: restored, skipped: d?.skipped || [] };
      if (saved.plan) {
        setPlan({ status: 'ready', data: saved.plan, step: PLAN_STEPS.length });
        setQStatus('done');
      } else {
        // a refresh mid-discovery: carry on with the next question
        latest.current.prompt = saved.prompt || latest.current.prompt;
        askNext(restored, d?.skipped || []);
      }
    },
    [askNext]
  );

  // Every change is kept with the project (sessionStorage): a refresh resumes here.
  useEffect(() => {
    const text = prompt.trim();
    if (!text || loadProject()?.prompt?.trim() !== text) return;
    saveProject({ discovery: { answers, skipped, approval, asked: asked.current, savedAt: Date.now() } });
  }, [prompt, answers, skipped, approval]);

  // 3. Final analysis → plan.
  const finish = useCallback(async () => {
    const { answers: used, mode: m, template: tpl, prompt: text } = latest.current;
    qCtrl.current?.abort();
    setPlan({ status: 'analysing', data: null, step: 0 });
    const started = Date.now();
    const stepper = setInterval(
      () => setPlan((p) => (p.status === 'analysing' ? { ...p, step: Math.min(p.step + 1, PLAN_STEPS.length - 1) } : p)),
      PLAN_MIN_MS / PLAN_STEPS.length
    );
    const fresh = await analyse(used);
    const prev = latest.current.bp;
    const ai = fresh || (prev.data && prev.forPrompt === text.trim() ? prev.data : null);
    const wait = PLAN_MIN_MS - (Date.now() - started);
    if (wait > 0) await sleep(wait);
    clearInterval(stepper);
    const type = ai ? ai.type : guessProductType(text, m, latest.current.template);
    const effective = [...used, ...Object.values(activeInferred(text, m, type, used))];
    const features = featuresFor(type, effective);
    // Sign-in, payments or live updates need a server even when "Website"
    // was picked; the plan then covers the backend too.
    const needsServer = features.some((f) => SERVER_FEATURES.includes(f.id));
    const planMode = m === 'frontend' && needsServer ? 'fullstack' : m;
    const data = buildPlan({ prompt: text, mode: planMode, type, template: tpl, answers: effective, features, stack: stackFor(planMode, features), ai });
    setPlan({ status: 'ready', data, step: PLAN_STEPS.length });
  }, [analyse]);

  // Approve the reviewed requirements, then create the plan.
  const approve = useCallback(async () => {
    setApproval({ status: 'approved', at: Date.now(), answers: latest.current.answers.length });
    await finish();
  }, [finish]);

  const type = bp.data ? bp.data.type : guessProductType(prompt, mode, template);
  const inferred = useMemo(() => activeInferred(prompt, mode, type, answers), [prompt, mode, type, answers]);
  const effective = useMemo(() => [...answers, ...Object.values(inferred)], [answers, inferred]);
  const ctx = useMemo(() => discoveryContext({ prompt, mode, type, answers: effective }), [prompt, mode, type, effective]);
  const applicable = useMemo(() => applicableTopics(ctx), [ctx]);
  const assessment = useMemo(() => assess(ctx, { answers, inferred, skipped, asked: asked.current }), [ctx, answers, inferred, skipped]);
  const features = useMemo(() => featuresFor(type, effective), [type, effective]);
  const spec = useMemo(
    () => buildSpec({ prompt, mode, type, answers, inferred, features, plan: plan.status === 'ready' ? plan.data : null }),
    [prompt, mode, type, answers, inferred, features, plan]
  );
  const coveredTopics = assessment.topics.filter((x) => x.status !== 'pending' && x.status !== 'skipped').map((x) => x.topic);

  const stale = bp.data != null && bp.forPrompt !== prompt.trim();
  return {
    status: bp.status,
    data: bp.data,
    error: bp.error,
    stale,
    updating: bp.status === 'loading' && bp.data != null,
    analyse: () => analyse(),
    start,
    restore,
    current: qStatus === 'ready' ? current : null,
    qStatus,
    qSource: current?.source || null,
    answers,
    skipped,
    answer,
    skip,
    removeAnswer,
    askMore,
    coverage: { covered: coveredTopics.length, total: applicable.length, topics: applicable },
    // Enough when every required topic is known (answered, delegated or read from the description).
    canFinish: assessment.enough || qStatus === 'done',
    finish,
    plan,
    // Change the ready plan's design (direction, theme, accent, type) in
    // place: only that section changes, nothing is regenerated.
    updateDesign: (change) =>
      setPlan((p) => (p.status === 'ready' && p.data ? { ...p, data: { ...p.data, design: change(p.data.design), editedAt: Date.now() } } : p)),
    fullPrompt: withAnswers(prompt, answers, inferred),
    // adaptive discovery
    inferred,
    assessment,
    spec,
    specText: specText(spec),
    approval,
    approve,
    editing,
    edit,
    back,
    cancelEdit,
    delegate,
    confirmInferred,
    dropped,
    dismissDropped: () => setDropped([]),
    features,
  };
}
