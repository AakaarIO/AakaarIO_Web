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

import { useCallback, useEffect, useRef, useState } from 'react';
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
    words: /chat|real[- ]?time|live updates?|messag|notifications?|multiplayer|collaborat/,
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
    words: /forms?\b|surveys?|applications?|questionnaires?|registrations?|intake/,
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
    words: /crud|inventory|tracker|manage|list of/,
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

export function guessProductType(text, mode) {
  const t = text.toLowerCase();
  let best = null;
  let bestScore = 0;
  for (const key of TYPE_ORDER) {
    const re = PRODUCT_TYPES[key].words;
    const hits = (t.match(new RegExp(re.source, 'g')) || []).length;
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
export function withAnswers(prompt, answers) {
  const text = prompt.trim();
  const useful = answers.filter((a) => a.answer);
  if (!useful.length) return text;
  return `${text}\n\nMore details:\n${useful.map((a) => `- ${a.question} ${a.answer}`).join('\n')}`;
}

// ─── Follow-up questions ────────────────────────────────────────────
// Used when the agent's /followups endpoint is unreachable, so the flow
// still works. Same shape as the API returns.
const Q = (id, question, why, options) => ({
  id,
  question,
  why,
  allow_custom: true,
  options: options.map(([label, on = [], off = []]) => ({ label, features_on: on, features_off: off })),
});

const COMMON_QUESTIONS = {
  audience: Q('audience', 'Who will use it most?', 'Shapes the tone, layout and what comes first.', [
    ['The general public'],
    ['My customers or clients'],
    ['My team or staff', ['roles_permissions']],
  ]),
  accounts: Q('accounts', 'Do people need to sign in?', 'Decides whether we add accounts and profiles.', [
    ['Yes, with email', ['user_accounts']],
    ['Yes, with Google too', ['user_accounts', 'social_login']],
    ['No sign-in needed', [], ['user_accounts', 'social_login', 'roles_permissions']],
  ]),
  payments: Q('payments', 'Will people pay inside the app?', 'Adds checkout, receipts and payouts if needed.', [
    ['Yes, one-off payments', ['payments']],
    ['Yes, monthly plans', ['subscriptions', 'payments']],
    ['No payments', [], ['payments', 'subscriptions']],
  ]),
  languages: Q('languages', 'Should it work in more than one language?', 'Adds a language switcher and translations.', [
    ['Just one language', [], ['multi_language']],
    ['Yes, a few languages', ['multi_language']],
  ]),
  notifications: Q('notifications', 'How should people hear about updates?', 'Decides which alerts we build.', [
    ['By email', ['email', 'notifications']],
    ['Live, inside the app', ['realtime_updates', 'notifications']],
    ['No alerts needed', [], ['notifications']],
  ]),
};

const TYPE_QUESTIONS = {
  MARKETPLACE: [
    Q('sellers', 'Who can sell or list things?', 'Decides seller sign-up and approval.', [
      ['Anyone can sign up', ['user_accounts']],
      ['Only people I approve', ['roles_permissions', 'admin_dashboard']],
    ]),
    Q('buyer_seller_chat', 'Should buyers and sellers message each other?', 'Adds in-app chat between people.', [
      ['Yes, in-app chat', ['messaging', 'realtime_updates']],
      ['No, keep it simple', [], ['messaging']],
    ]),
  ],
  E_COMMERCE: [
    Q('delivery', 'How do customers get their order?', 'Adds shipping options and tracking if needed.', [
      ['I ship it to them', ['shipping']],
      ['They pick it up', [], ['shipping']],
      ['It’s digital', [], ['shipping', 'inventory']],
    ]),
  ],
  BOOKING_SYSTEM: [
    Q('booking_payment', 'Do people pay when they book?', 'Adds deposits or full payment at booking.', [
      ['Yes, pay to book', ['payments']],
      ['No, pay later', [], ['payments']],
    ]),
    Q('reminders', 'Should we send booking reminders?', 'Adds reminder emails before appointments.', [
      ['Yes, email reminders', ['email', 'notifications']],
      ['No reminders', [], ['notifications']],
    ]),
  ],
  SAAS_DASHBOARD: [
    Q('teams', 'Will teams share one account?', 'Adds team invites and roles.', [
      ['Yes, teams with roles', ['roles_permissions']],
      ['No, one person each', [], ['roles_permissions']],
    ]),
  ],
  SOCIAL_PLATFORM: [
    Q('posts', 'What will people share?', 'Decides uploads and what a post looks like.', [
      ['Text posts', []],
      ['Photos and videos', ['file_uploads']],
      ['Links and articles', ['blog_cms']],
    ]),
  ],
  LOGISTICS: [
    Q('tracking', 'Should customers track deliveries live?', 'Adds a live map for customers.', [
      ['Yes, on a live map', ['maps', 'realtime_updates']],
      ['Status updates are enough', ['notifications'], ['realtime_updates']],
    ]),
  ],
  CONTENT_SITE: [
    Q('updates', 'Will you post news or articles?', 'Adds a blog you can update yourself.', [
      ['Yes, regularly', ['blog_cms', 'seo']],
      ['No, it stays the same', [], ['blog_cms']],
    ]),
    Q('contact', 'How should visitors reach you?', 'Adds the right contact options.', [
      ['A contact form', ['contact_form']],
      ['Book a call or visit', ['calendar_booking']],
      ['Just show my details', [], ['contact_form']],
    ]),
  ],
};

function fallbackQuestions(type, answeredIds, limit = 4) {
  const pool = [
    ...(TYPE_QUESTIONS[type] || []),
    COMMON_QUESTIONS.audience,
    ...(type === 'CONTENT_SITE' ? [] : [COMMON_QUESTIONS.accounts]),
    ...(['MARKETPLACE', 'E_COMMERCE', 'SAAS_DASHBOARD'].includes(type) ? [] : [COMMON_QUESTIONS.payments]),
    COMMON_QUESTIONS.notifications,
    COMMON_QUESTIONS.languages,
  ];
  const seen = new Set(answeredIds);
  const out = [];
  for (const q of pool) {
    if (seen.has(q.id)) continue;
    seen.add(q.id);
    out.push(q);
    if (out.length === limit) break;
  }
  return out;
}

// ─── Blueprint Agent calls ──────────────────────────────────────────
const API_BASE = () => process.env.NEXT_PUBLIC_API_BASE_URL || 'http://localhost:8000';
const BLUEPRINT_PATH = process.env.NEXT_PUBLIC_API_BLUEPRINT || '/api/v1/app/blueprint/generate';
const FOLLOWUPS_PATH = process.env.NEXT_PUBLIC_API_BLUEPRINT_FOLLOWUPS || '/api/v1/app/blueprint/followups';

async function postJSON(path, payload, signal) {
  const res = await fetch(`${API_BASE()}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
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

/**
 * useBlueprintSession(prompt, mode)
 * ----------------------------------------
 * The whole Blueprint.io conversation:
 *  1. Auto-analyse once the description is written (or on demand).
 *  2. Fetch follow-up questions (agent, or a built-in set if unreachable).
 *  3. After each answer, update features instantly and re-run the agent
 *     in the background with the answers included.
 *
 * Returns blueprint state (status, data, error, stale, updating), the
 * question flow (questions, index, current, qStatus, answers) and actions
 * (analyse, answer, skip, removeAnswer, askMore).
 */
export function useBlueprintSession(prompt, mode) {
  const [bp, setBp] = useState({ status: 'idle', data: null, error: '', forPrompt: '' });
  const [questions, setQuestions] = useState([]);
  const [index, setIndex] = useState(0);
  const [qStatus, setQStatus] = useState('idle'); // idle | loading | ready | done
  const [qSource, setQSource] = useState(null); // 'agent' | 'builtin'
  const [answers, setAnswers] = useState([]);
  const bpCtrl = useRef(null);
  const qCtrl = useRef(null);
  const autoRan = useRef(false);
  const latest = useRef({ prompt, answers, bp, mode });
  latest.current = { prompt, answers, bp, mode };
  const qStatusRef = useRef(qStatus);
  qStatusRef.current = qStatus;

  useEffect(
    () => () => {
      bpCtrl.current?.abort();
      qCtrl.current?.abort();
    },
    []
  );

  const fetchQuestions = useCallback(async (data, answered) => {
    const { prompt: text, mode: m } = latest.current;
    const type = data ? data.type : guessProductType(text, m);
    qCtrl.current?.abort();
    const ctrl = new AbortController();
    qCtrl.current = ctrl;
    setQStatus('loading');
    let next;
    try {
      const body = await postJSON(
        FOLLOWUPS_PATH,
        {
          description: withAnswers(text, answered),
          system_type: type,
          entities: data ? data.entities.map((e) => e.name) : [],
          answered: answered.map((a) => ({ id: a.id, question: a.question, answer: a.answer })),
          limit: 4,
        },
        ctrl.signal
      );
      next = Array.isArray(body?.questions) ? body.questions : [];
      setQSource('agent');
    } catch (err) {
      if (err.name === 'AbortError') return;
      console.warn('[blueprint] follow-up questions unavailable, using built-in set:', err.body || err);
      next = null;
    }
    if (!next || !next.length) {
      next = fallbackQuestions(type, answered.map((a) => a.id));
      setQSource('builtin');
    }
    setQuestions(next);
    setIndex(0);
    setQStatus(next.length ? 'ready' : 'done');
  }, []);

  const analyse = useCallback(
    async (answersOverride) => {
      const { prompt: text, answers: current } = latest.current;
      const base = text.trim();
      if (!base) return;
      const used = answersOverride || current;
      bpCtrl.current?.abort();
      const ctrl = new AbortController();
      bpCtrl.current = ctrl;
      setBp((s) => ({ ...s, status: 'loading', error: '' }));
      try {
        const body = await postJSON(BLUEPRINT_PATH, { description: withAnswers(base, used) }, ctrl.signal);
        if (!body?.blueprint) throw Object.assign(new Error('agent'), { status: 500, body });
        const data = normalise(body);
        setBp({ status: 'done', data, error: '', forPrompt: base });
        // First analysis of this description → start the questions.
        if (!answersOverride && qStatusRef.current === 'idle') fetchQuestions(data, used);
      } catch (err) {
        if (err.name === 'AbortError') return;
        // A warning, not an error: an offline API is an expected state.
        console.warn('[blueprint] analysis failed:', err.body || err);
        setBp((s) => ({ ...s, status: 'error', error: friendlyAgentError(err) }));
        // Keep the conversation going even without the agent.
        if (qStatusRef.current === 'idle') fetchQuestions(null, used);
      }
    },
    [fetchQuestions]
  );

  // 1. Auto-start once, after the person pauses on a real description.
  useEffect(() => {
    if (autoRan.current || prompt.trim().length < AUTO_MIN_CHARS) return undefined;
    const t = setTimeout(() => {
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
    setQuestions([]);
    setIndex(0);
    setQStatus('idle');
    setQSource(null);
    setAnswers([]);
  }, [prompt]);

  const advance = useCallback(() => {
    setIndex((i) => {
      const next = i + 1;
      if (next >= questions.length) setQStatus('done');
      return next;
    });
  }, [questions.length]);

  // 3. Each answer: record it, move on, and refresh the blueprint.
  const answer = useCallback(
    (question, option, customText) => {
      const entry = {
        id: question.id,
        question: question.question,
        answer: customText ? customText.trim() : option.label,
        custom: !!customText,
        features_on: option?.features_on || [],
        features_off: option?.features_off || [],
      };
      const next = [...latest.current.answers.filter((a) => a.id !== entry.id), entry];
      setAnswers(next);
      advance();
      autoRan.current = true;
      analyse(next);
    },
    [advance, analyse]
  );

  const skip = useCallback(() => advance(), [advance]);

  const removeAnswer = useCallback(
    (id) => {
      const next = latest.current.answers.filter((a) => a.id !== id);
      setAnswers(next);
      analyse(next);
    },
    [analyse]
  );

  const askMore = useCallback(() => {
    fetchQuestions(latest.current.bp.data, latest.current.answers);
  }, [fetchQuestions]);

  const stale = bp.data != null && bp.forPrompt !== prompt.trim();
  return {
    status: bp.status,
    data: bp.data,
    error: bp.error,
    stale,
    updating: bp.status === 'loading' && bp.data != null,
    analyse: () => analyse(),
    questions,
    index,
    current: qStatus === 'ready' ? questions[index] : null,
    qStatus,
    qSource,
    answers,
    answer,
    skip,
    removeAnswer,
    askMore,
    fullPrompt: withAnswers(prompt, answers),
  };
}
