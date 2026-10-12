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

import { getToken } from '@/lib/auth';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { MIN_TOPICS_TO_PLAN, applicableTopics, discoveryContext, nextBuiltinQuestion, nextTopic } from './discovery';
import { buildPlan } from './plan';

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

// ─── Blueprint Agent calls ──────────────────────────────────────────
const API_BASE = () => process.env.NEXT_PUBLIC_API_BASE_URL || 'http://localhost:8000';
const BLUEPRINT_PATH = process.env.NEXT_PUBLIC_API_BLUEPRINT || '/api/v1/app/blueprint/generate';
const FOLLOWUPS_PATH = process.env.NEXT_PUBLIC_API_BLUEPRINT_FOLLOWUPS || '/api/v1/app/blueprint/followups';

async function postJSON(path, payload, signal) {
  // The Blueprint Agent spends LLM quota and credits, so it requires a signed-in
  // account; without one the panel falls back to its local plan (status 401).
  const token = getToken();
  const res = await fetch(`${API_BASE()}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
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
    const type = b.data ? b.data.type : guessProductType(text, m);
    const ctx = discoveryContext({ prompt: text, mode: m, type, answers: answered });
    const covered = new Set([...answered.map((a) => a.topic), ...skippedTopics]);
    const topic = nextTopic(ctx, covered);
    if (!topic) {
      setCurrent(null);
      setQStatus('done');
      return;
    }
    qCtrl.current?.abort();
    const ctrl = new AbortController();
    qCtrl.current = ctrl;
    setQStatus('loading');

    let q = null;
    if (agentAsks.current !== false) {
      try {
        const body = await postJSON(
          FOLLOWUPS_PATH,
          {
            description: withAnswers(text, answered),
            system_type: type,
            entities: b.data ? b.data.entities.map((e) => e.name) : [],
            answered: answered.map((a) => ({ id: a.id, question: a.question, answer: a.answer })),
            focus_topics: [topic],
            limit: 1,
          },
          ctrl.signal
        );
        const first = Array.isArray(body?.questions) ? body.questions[0] : null;
        if (first) {
          q = { ...first, id: topic, topic, source: 'agent' };
          agentAsks.current = true;
        }
      } catch (err) {
        if (err.name === 'AbortError') return;
        console.warn('[blueprint] agent questions unavailable, using the built-in engine:', err.body || err);
        agentAsks.current = false;
      }
    }
    if (!q) q = nextBuiltinQuestion(ctx, covered);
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
      let data = null;
      try {
        const body = await postJSON(BLUEPRINT_PATH, { description: withAnswers(base, used) }, ctrl.signal);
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
      // First analysis of this description → start the discovery.
      if (!answersOverride && qStatusRef.current === 'idle') askNext(used, latest.current.skipped);
      return data;
    },
    [askNext]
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
    setCurrent(null);
    setQStatus('idle');
    setAnswers([]);
    setSkipped([]);
    setPlan({ status: 'idle', data: null, step: 0 });
  }, [prompt]);

  // Anything that changes the answers makes a finished plan out of date.
  const markStale = () => setPlan((p) => (p.status === 'ready' ? { ...p, status: 'stale' } : p));

  // 2. Each answer: record it and move on to the next topic.
  const answer = useCallback(
    (question, option, customText, picked) => {
      const entry = makeAnswer(question, option, customText, picked);
      const next = [...latest.current.answers.filter((a) => a.topic !== entry.topic), entry];
      setAnswers(next);
      markStale();
      autoRan.current = true;
      askNext(next, latest.current.skipped);
    },
    [askNext]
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
  const restore = useCallback((saved) => {
    if (!saved?.answers?.length && !saved?.plan) return;
    autoRan.current = true;
    setAnswers((saved.answers || []).map((x) => ({ features_on: [], features_off: [], values: [], ...x, id: x.topic })));
    setQStatus('done');
    if (saved.plan) setPlan({ status: 'ready', data: saved.plan, step: PLAN_STEPS.length });
  }, []);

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
    const type = ai ? ai.type : guessProductType(text, m);
    const features = featuresFor(type, used);
    // Sign-in, payments or live updates need a server even when "Website"
    // was picked; the plan then covers the backend too.
    const needsServer = features.some((f) => SERVER_FEATURES.includes(f.id));
    const planMode = m === 'frontend' && needsServer ? 'fullstack' : m;
    const data = buildPlan({ prompt: text, mode: planMode, type, template: tpl, answers: used, features, stack: stackFor(planMode, features), ai });
    setPlan({ status: 'ready', data, step: PLAN_STEPS.length });
  }, [analyse]);

  const type = bp.data ? bp.data.type : guessProductType(prompt, mode);
  const ctx = useMemo(() => discoveryContext({ prompt, mode, type, answers }), [prompt, mode, type, answers]);
  const applicable = useMemo(() => applicableTopics(ctx), [ctx]);
  const coveredTopics = answers.map((a) => a.topic).filter((t) => applicable.includes(t));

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
    canFinish: answers.length >= MIN_TOPICS_TO_PLAN || qStatus === 'done',
    finish,
    plan,
    fullPrompt: withAnswers(prompt, answers),
  };
}
