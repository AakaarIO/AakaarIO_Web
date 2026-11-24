/**
 * Blueprint.io discovery
 * ----------------------------------------
 * The questions Blueprint.io asks before it plans anything, grouped into
 * the topics a product architect would cover. One question at a time: the
 * next topic, its wording and its options all depend on the description
 * and on what was already answered (a team tool gets asked about roles, a
 * "no sign-in" answer skips them, a CRM gets CRM-shaped options, a
 * description that already says "dark UI" gets asked about the feel, not
 * the colour).
 *
 * When the API is up, the Blueprint Agent (Gemini) writes the question for
 * the chosen topic; this module is the built-in engine the flow falls back
 * to, and the source of truth for which topics exist and when they apply.
 *
 * Adaptive engine (the parts the session uses to decide what to ask):
 *   STAGES / TOPIC_META   six stages (Business → Audience → Design → Features
 *                         → Technical → Review); per topic: stage, whether it's
 *                         required, what it depends on, whether "let AI
 *                         decide" is safe
 *   inferFromPrompt()     topics the description already settles — recorded
 *                         as assumptions (with the words that settled them),
 *                         never asked, always editable, never "confirmed"
 *   nextTopicByImpact()   required topics first, then optional, stage order
 *   assess()              completeness per stage and overall; "enough" when
 *                         every applicable required topic is known — not a
 *                         fixed question count. MAX_QUESTIONS bounds it.
 *   reconcile()           an answer changed: dependent answers that no longer
 *                         apply are dropped (with why), others flagged to re-check
 *   questionModel()       the structured form of a question (question_id,
 *                         category, purpose, input_type, options, required,
 *                         dependencies, status)
 *   validQuestion()       checks an AI-written question before it's used
 */

import { FEATURES, PRODUCT_TYPES, featuresFor } from './blueprint';

// Asking order inside a stage. (Required topics are asked before optional ones.)
export const TOPICS = [
  { id: 'business', label: 'Business requirements' },
  { id: 'offer', label: 'What it offers' },
  { id: 'goals', label: 'Product goals' },
  { id: 'existing', label: 'New or existing' },
  { id: 'users', label: 'Target users' },
  { id: 'flows', label: 'User flows' },
  { id: 'design', label: 'Design preferences' },
  { id: 'brand', label: 'Brand & references' },
  { id: 'frontend', label: 'Frontend' },
  { id: 'features', label: 'Core features' },
  { id: 'auth', label: 'Authentication' },
  { id: 'roles', label: 'Roles & permissions' },
  { id: 'database', label: 'Database structure' },
  { id: 'apis', label: 'APIs & integrations' },
  { id: 'backend', label: 'Backend architecture' },
  { id: 'technical', label: 'Technical requirements' },
  { id: 'deployment', label: 'Deployment' },
  { id: 'scale', label: 'Scalability' },
  { id: 'constraints', label: 'Constraints' },
  { id: 'launch', label: 'After launch' },
];

export const STAGES = [
  { id: 'business', label: 'Business' },
  { id: 'audience', label: 'Audience' },
  { id: 'design', label: 'Design' },
  { id: 'features', label: 'Features' },
  { id: 'technical', label: 'Technical setup', short: 'Technical' },
  { id: 'review', label: 'Review' },
];
export const STAGE_LABEL = Object.fromEntries(STAGES.map((s) => [s.id, s.label]));

// stage · required · depends on · "let AI decide" is safe
const meta = (stage, required, dependsOn = [], delegable = true) => ({ stage, required, dependsOn, delegable });
export const TOPIC_META = {
  business: meta('business', true, [], false),
  offer: meta('business', false, ['business'], false),
  goals: meta('business', false, ['business']),
  existing: meta('business', false, [], false),
  users: meta('audience', true, ['business']),
  flows: meta('audience', false, ['users']),
  design: meta('design', true),
  brand: meta('design', false, ['design']),
  frontend: meta('design', false, ['flows']),
  features: meta('features', true, ['business', 'users']),
  auth: meta('features', true, ['users']),
  roles: meta('features', false, ['auth', 'users']),
  database: meta('features', false, ['features']),
  apis: meta('features', false, ['features']),
  backend: meta('features', false, ['features']),
  technical: meta('technical', false),
  deployment: meta('technical', false),
  scale: meta('technical', false),
  constraints: meta('technical', false, [], false),
  launch: meta('technical', false),
};

// A session never asks more than this, however much is left (no endless discovery).
export const MAX_QUESTIONS = 14;

export const TOPIC_LABEL = Object.fromEntries(TOPICS.map((t) => [t.id, t.label]));

// Kept for older callers: completeness (assess) decides when there's enough.
export const MIN_TOPICS_TO_PLAN = 6;

const opt = (label, features_on = [], features_off = [], extra = {}) => ({ label, features_on, features_off, ...extra });

const has = (text, re) => re.test(text);

// Words for the thing being built, for friendlier questions.
function noun(ctx) {
  if (has(ctx.text, /\bcrm\b/)) return 'CRM';
  const t = PRODUCT_TYPES[ctx.type] || PRODUCT_TYPES.OTHER;
  return t.label.split(' / ')[0].toLowerCase();
}

// Records people are likely to keep, by kind of product. Used for the
// database question and later for the plan's entities.
export const ENTITY_IDEAS = {
  CRM: ['Customers', 'Deals', 'Activities', 'Companies', 'Tasks', 'Invoices'],
  SAAS_DASHBOARD: ['Customers', 'Reports', 'Activities', 'Subscriptions', 'Teams', 'Invoices'],
  E_COMMERCE: ['Products', 'Orders', 'Customers', 'Reviews', 'Coupons', 'Inventory'],
  MARKETPLACE: ['Listings', 'Orders', 'Sellers', 'Reviews', 'Payouts', 'Messages'],
  BOOKING_SYSTEM: ['Bookings', 'Services', 'Staff', 'Customers', 'Time slots', 'Payments'],
  SOCIAL_PLATFORM: ['Posts', 'Comments', 'Follows', 'Likes', 'Messages', 'Groups'],
  REAL_TIME: ['Channels', 'Messages', 'Members', 'Notifications', 'Files'],
  LOGISTICS: ['Shipments', 'Drivers', 'Routes', 'Vehicles', 'Customers', 'Warehouses'],
  FORM_HEAVY: ['Forms', 'Submissions', 'Reviewers', 'Files', 'Statuses'],
  CONTENT_SITE: ['Pages', 'Articles', 'Enquiries', 'Services', 'Testimonials'],
  CRUD_APP: ['Items', 'Categories', 'Notes', 'Tags', 'Owners'],
  OTHER: ['Items', 'Categories', 'Notes', 'Activity'],
};

export function entityIdeas(type, text = '') {
  return /\bcrm\b/.test(text) ? ENTITY_IDEAS.CRM : ENTITY_IDEAS[type] || ENTITY_IDEAS.OTHER;
}

// ─── Question writers, one per topic ────────────────────────────────
// Each returns a question for the current context, or null when the topic
// doesn't apply (e.g. roles when nobody signs in).
const WRITERS = {
  business(ctx) {
    const options =
      ctx.type === 'CONTENT_SITE'
        ? [opt('Win new customers or clients'), opt('Show my work or story'), opt('Sell products or services', ['contact_form'])]
        : [
            opt('Run my own business better'),
            opt('Sell it to other businesses', ['subscriptions']),
            opt('An internal tool for my team', ['roles_permissions']),
            opt('A side project or MVP'),
          ];
    return {
      question: `What is this ${noun(ctx)} mainly for?`,
      why: 'Sets the priorities the rest of the plan follows.',
      options,
    };
  },

  offer(ctx) {
    const byType = {
      E_COMMERCE: ['Physical products', 'Digital products', 'Both'],
      BOOKING_SYSTEM: ['Appointments with a person', 'Classes or sessions', 'Rooms, tables or equipment'],
      CONTENT_SITE: ['Services I provide', 'Products I make', 'My work and experience'],
      MARKETPLACE: ['Products from many sellers', 'Services from many providers', 'Rentals'],
    };
    const list = byType[ctx.type] || ['Saves time on manual work', 'Keeps everything in one place', 'Gives a clear view of the numbers'];
    return {
      question: ctx.type in byType ? 'What does the business offer?' : `What problem does the ${noun(ctx)} solve?`,
      why: 'Shapes the pages, the wording and what the main screen promotes.',
      options: list.map((l) => opt(l)),
    };
  },

  existing() {
    return {
      question: 'Is this a new business or an existing one?',
      why: 'An existing business brings content, a brand or a site to build on.',
      options: [
        opt('A brand-new idea'),
        opt('Existing business, no website yet'),
        opt('Existing business with a site to replace'),
        opt('Extending an app I already have'),
      ],
    };
  },

  brand(ctx) {
    if (/no brand|no logo|you (decide|choose)|surprise me/.test(ctx.text)) return null;
    return {
      question: 'Do you have a brand or a site you’d like it to feel like?',
      why: 'Lets the design start from your colours and logo instead of a guess.',
      options: [
        opt('I have a logo and colours', [], [], { recommended: false }),
        opt('I have a site I like as a reference'),
        opt('No brand yet — create one for me', [], [], { recommended: true }),
      ],
    };
  },

  launch(ctx) {
    const site = ctx.type === 'CONTENT_SITE' || ctx.type === 'E_COMMERCE';
    return {
      question: 'Once it’s live, what should we look after?',
      why: 'Sets up monitoring and SEO in Maintenance IO — nothing changes your site without your approval.',
      multi: true,
      options: [
        opt('Uptime & error monitoring', [], [], { value: 'monitoring', selected: true }),
        opt('A first SEO check', ['seo'], [], { value: 'seo_audit', selected: site }),
        opt('Regular SEO checks', ['seo'], [], { value: 'seo_schedule' }),
        opt('Visitor analytics', ['analytics'], [], { value: 'analytics' }),
      ],
    };
  },

  users(ctx) {
    const internal = /internal tool/i.test(ctx.a.business || '');
    return {
      question: internal ? 'Who on the team will use it day to day?' : 'Who will use it day to day?',
      why: 'Decides accounts, what each person sees first and the tone.',
      options: internal
        ? [
            opt('Sales & account managers', ['user_accounts', 'roles_permissions']),
            opt('Support & operations', ['user_accounts', 'roles_permissions']),
            opt('Managers & founders', ['user_accounts', 'analytics']),
            opt('The whole company', ['user_accounts', 'roles_permissions']),
          ]
        : [
            opt('My team or staff', ['user_accounts', 'roles_permissions']),
            opt('My customers', ['user_accounts']),
            opt('Both staff and customers', ['user_accounts', 'roles_permissions']),
            opt('The general public'),
          ],
    };
  },

  features(ctx) {
    const recommended = featuresFor(ctx.type, []).map((f) => f.id);
    const mentioned = Object.keys(FEATURES).filter((id) => ctx.features.has(id));
    const ids = [...new Set([...mentioned, ...recommended])].slice(0, 7);
    return {
      question: `Which of these should the ${noun(ctx)} do on day one?`,
      why: 'Your picks become the first release; the rest can come later.',
      multi: true,
      options: ids.map((id) => opt(FEATURES[id].label, [id], [], { value: id, selected: ctx.features.has(id) || recommended.includes(id) })),
    };
  },

  flows(ctx) {
    const crm = /\bcrm\b|customer/.test(ctx.text);
    const byType = {
      SAAS_DASHBOARD: crm
        ? ['Sign in and see the pipeline', 'Add or find a customer', 'Log a call or note', 'Check this month’s numbers']
        : ['Sign in and see the dashboard', 'Add a new record', 'Look at reports', 'Invite a teammate'],
      E_COMMERCE: ['Browse and search products', 'Add to cart and check out', 'Track an order'],
      MARKETPLACE: ['Search listings', 'List something for sale', 'Message a seller'],
      BOOKING_SYSTEM: ['Pick a time and book', 'See my upcoming bookings', 'Reschedule or cancel'],
      SOCIAL_PLATFORM: ['Scroll the feed', 'Create a post', 'Follow people'],
      CONTENT_SITE: ['Read about us', 'Browse the work', 'Get in touch'],
    };
    const list = byType[ctx.type] || ['Sign in and see an overview', 'Add something new', 'Search and filter a list'];
    return {
      question: 'What’s the first thing someone does after opening it?',
      why: 'That journey gets designed first and kept the shortest.',
      options: list.map((l) => opt(l)),
    };
  },

  auth(ctx) {
    const mentioned = ctx.features.has('user_accounts') || /auth|log ?in|sign[- ]?in|accounts?/.test(ctx.text);
    return {
      question: mentioned ? 'You mentioned sign-in — how should people sign in?' : 'Do people need to sign in?',
      why: 'Decides the sign-in screens, sessions and account security.',
      options: [
        opt('Email and password', ['user_accounts']),
        opt('Email plus Google', ['user_accounts', 'social_login']),
        opt('Magic link, no password', ['user_accounts']),
        ...(mentioned ? [] : [opt('No sign-in needed', [], ['user_accounts', 'social_login', 'roles_permissions'])]),
      ],
    };
  },

  roles(ctx) {
    if (/no sign-in/i.test(ctx.a.auth || '')) return null;
    const team = /team|staff|company|sales|support|manager/i.test(`${ctx.a.users || ''} ${ctx.a.business || ''}`);
    return {
      question: team ? 'Should teammates have different permissions?' : 'Who can do what?',
      why: 'Sets up roles and what each one can see or change.',
      options: team
        ? [
            opt('Everyone can do everything', [], ['roles_permissions']),
            opt('Admins and members', ['roles_permissions', 'admin_dashboard']),
            opt('Admin, manager and member', ['roles_permissions', 'admin_dashboard']),
          ]
        : [
            opt('Everyone is the same', [], ['roles_permissions']),
            opt('Me as admin, everyone else a user', ['roles_permissions', 'admin_dashboard']),
            opt('Several roles', ['roles_permissions', 'admin_dashboard']),
          ],
    };
  },

  database(ctx) {
    const ideas = entityIdeas(ctx.type, ctx.text);
    return {
      question: 'Which records does it need to keep?',
      why: 'These become the database tables and the screens that manage them.',
      multi: true,
      options: ideas.map((e, i) => opt(e, [], [], { value: e, selected: i < 3 || ctx.text.includes(e.toLowerCase().replace(/s$/, '')) })),
    };
  },

  frontend(ctx) {
    const byType = {
      SAAS_DASHBOARD: ['Key numbers and charts', 'A table to work through', 'Recent activity', 'A to-do list'],
      E_COMMERCE: ['Featured products', 'Categories to browse', 'Deals and offers'],
      CONTENT_SITE: ['A big hero and our story', 'Our work or services', 'Ways to contact us'],
      BOOKING_SYSTEM: ['A calendar of free slots', 'Services and prices', 'My bookings'],
    };
    const list = byType[ctx.type] || ['An overview with numbers', 'A list to work through', 'What’s new since last time'];
    return {
      question: 'What should the main screen show first?',
      why: 'Shapes the home screen layout on the canvas.',
      options: list.map((l) => opt(l, /charts|numbers/i.test(l) ? ['analytics'] : [])),
    };
  },

  design(ctx) {
    const dark = /\bdark\b/.test(ctx.text);
    const light = /\blight\b/.test(ctx.text);
    return {
      question: dark ? 'You asked for a dark UI — what feel should it have?' : light ? 'You asked for a light UI — what feel should it have?' : 'What look and feel do you want?',
      why: 'Picks the colours, type and spacing for the design system.',
      options:
        dark || light
          ? [opt('Clean and minimal'), opt('Bold and colourful'), opt('Soft and friendly'), opt('Dense and data-heavy')]
          : [opt('Dark and modern'), opt('Light and clean'), opt('Bold and colourful'), opt('Match my brand colours')],
    };
  },

  apis(ctx) {
    const list = [
      ['Payments (Stripe)', ['payments'], 'stripe'],
      ['Emails (Resend)', ['email'], 'resend'],
      ['Calendar sync', ['calendar_booking'], 'calendar'],
      ['Slack alerts', ['notifications'], 'slack'],
      ['File storage', ['file_uploads'], 'files'],
      ['Maps', ['maps'], 'maps'],
    ];
    const relevant = list.filter(([, f]) => !(f[0] === 'maps' && !['LOGISTICS', 'MARKETPLACE', 'BOOKING_SYSTEM'].includes(ctx.type)));
    return {
      question: 'Which outside services should it connect to?',
      why: 'Adds the API keys, webhooks and code for each one.',
      multi: true,
      options: relevant.map(([l, f, v]) => opt(l, f, [], { value: v, selected: f.some((x) => ctx.features.has(x)) })),
    };
  },

  backend(ctx) {
    if (ctx.mode === 'frontend' && !ctx.features.has('user_accounts')) return null;
    return {
      question: 'Should anything happen automatically in the background?',
      why: 'Adds background jobs, schedules and live updates to the backend.',
      multi: true,
      options: [
        opt('Send emails or reminders', ['email', 'notifications'], [], { value: 'emails' }),
        opt('Update screens live', ['realtime_updates'], [], { value: 'realtime' }),
        opt('Nightly reports or imports', [], [], { value: 'jobs' }),
        opt('Webhooks from other tools', [], [], { value: 'webhooks' }),
      ],
    };
  },

  technical() {
    return {
      question: 'Where will people mostly use it?',
      why: 'Decides the layouts we design and test first.',
      options: [opt('On a computer'), opt('Mostly on phones'), opt('Both, equally', [], [], { recommended: true }), opt('Web now, a mobile app later')],
    };
  },

  goals(ctx) {
    const selling = /sell it|subscriptions/i.test(ctx.a.business || '');
    return {
      question: 'What would make it a success in the first three months?',
      why: 'Decides what we measure and put on the dashboard.',
      options: selling
        ? [opt('Paying customers', ['analytics']), opt('Sign-ups and activity', ['analytics']), opt('Fewer support requests')]
        : [opt('Save my team time'), opt('A clearer view of the numbers', ['analytics']), opt('Happier customers'), opt('Launch fast and learn')],
    };
  },

  scale() {
    return {
      question: 'How many people might use it in the first year?',
      why: 'Sizes the database, caching and hosting plan.',
      options: [opt('Under 100', [], [], { recommended: true }), opt('100 to 10,000'), opt('More than 10,000', ['realtime_updates'])],
    };
  },

  deployment() {
    return {
      question: 'Where should it be hosted?',
      why: 'Sets up environments, domains and the deploy pipeline.',
      options: [opt('Aakaar Cloud (recommended)', [], [], { recommended: true }), opt('Vercel with a managed database'), opt('My own cloud (AWS / GCP)'), opt('Not sure yet')],
    };
  },

  constraints() {
    return {
      question: 'Is there anything we must work around?',
      why: 'Keeps the plan realistic — and nothing is added that you can’t use.',
      multi: true,
      options: [
        opt('A launch deadline', [], [], { value: 'deadline' }),
        opt('A tight budget', [], [], { value: 'budget' }),
        opt('Data privacy (GDPR)', [], [], { value: 'privacy' }),
        opt('Must work with existing tools', [], [], { value: 'existing' }),
      ],
    };
  },
};

// ─── Context from the description + answers ─────────────────────────
export function discoveryContext({ prompt, mode, type, answers }) {
  const text = (prompt || '').toLowerCase();
  const a = Object.fromEntries(answers.map((x) => [x.topic, x.answer]));
  const features = new Set();
  // Parts the description names outright count as wanted.
  const MENTIONS = {
    user_accounts: /auth|log ?in|sign[- ]?(in|up)|accounts?/,
    analytics: /analytic|charts?|metrics|reports?/,
    payments: /payments?|checkout|stripe|billing/,
    search_filters: /search|filters?/,
    // sending email, not a form's email field ("name, email and message")
    email: /(send|sends|sending|transactional|welcome|reminder|confirmation) emails?|emails? (notifications?|reminders?|alerts?|confirmations?)|email sign-?ups?|newsletters?/,
    notifications: /notification|alerts?/,
    // people messaging each other, not a contact form's message field
    messaging: /chat|messaging|direct messages?|in-app messages?/,
    file_uploads: /uploads?|photos?|images?/,
    roles_permissions: /roles?|permissions?|admin/,
    realtime_updates: /real[- ]?time|live updates?/,
  };
  for (const [id, re] of Object.entries(MENTIONS)) if (re.test(text)) features.add(id);
  for (const x of answers) {
    for (const f of x.features_off || []) features.delete(f);
    for (const f of x.features_on || []) features.add(f);
  }
  return { text, mode, type, a, features };
}

export function applicableTopics(ctx) {
  return TOPICS.filter((t) => WRITERS[t.id](ctx) !== null).map((t) => t.id);
}

/** The next built-in question, or null when every applicable topic is covered. */
export function nextBuiltinQuestion(ctx, coveredTopics) {
  for (const t of TOPICS) {
    if (coveredTopics.has(t.id)) continue;
    const q = WRITERS[t.id](ctx);
    if (!q) continue;
    return { id: t.id, topic: t.id, allow_custom: true, source: 'builtin', ...q };
  }
  return null;
}

/** The next topic to ask about (used to steer the Blueprint Agent). */
export function nextTopic(ctx, coveredTopics) {
  return TOPICS.find((t) => !coveredTopics.has(t.id) && WRITERS[t.id](ctx) !== null)?.id || null;
}


// ─── Adaptive engine ────────────────────────────────────────────────
const firstOrRecommended = (q) => q.options.find((o) => o.recommended) || q.options[0];

/** The question for a topic in the structured shape (plus the fields the chat uses). */
export function questionModel(topic, ctx, status = 'pending') {
  const q = WRITERS[topic]?.(ctx);
  if (!q) return null;
  const m = TOPIC_META[topic] || meta('features', false);
  return {
    question_id: topic,
    category: m.stage,
    question: q.question,
    purpose: q.why,
    input_type: q.multi ? 'multi_select' : 'single_select',
    options: q.options,
    required: m.required,
    dependencies: m.dependsOn,
    delegable: m.delegable,
    status,
    // the chat's fields
    id: topic,
    topic,
    why: q.why,
    multi: !!q.multi,
    allow_custom: true,
    source: 'builtin',
  };
}

/** What "let AI decide" picks: the recommended option (or the first; for multi, the pre-selected ones). */
export function delegatedChoice(q) {
  if (q.multi) {
    const picked = q.options.filter((o) => o.selected);
    return { picked: (picked.length ? picked : [q.options[0]]).map((o) => o.label) };
  }
  return { option: firstOrRecommended(q) };
}

// Phrases that settle a topic outright. Each yields an assumption with the words that settled it.
const INFER = [
  ['business', /\binternal tool\b|for (my|our) (team|staff|company)\b/, 'An internal tool for my team', ['roles_permissions']],
  ['business', /\b(saas|subscription|sell (it )?to (other )?businesses|b2b)\b/, 'Sell it to other businesses', ['subscriptions']],
  ['business', /\b(my|our) (shop|store|salon|studio|clinic|restaurant|agency|practice|business)\b/, 'Run my own business better', []],
  ['business', /\bportfolio\b/, 'Show my work or story', []],
  ['business', /\b(side project|mvp|prototype)\b/, 'A side project or MVP', []],
  ['users', /\bfor (small )?(businesses|companies|teams)\b|\bb2b\b/, 'Businesses and their teams', ['user_accounts']],
  ['users', /\b(my|our) (team|staff|employees|sales team|support team)\b|\bsmall sales team\b/, 'My team or staff', ['user_accounts', 'roles_permissions']],
  ['users', /\b(customers|clients|patients|students|guests|members) (can|will|book|buy|order|sign)/, 'My customers', ['user_accounts']],
  ['auth', /\bno (login|log-in|sign[- ]?in|accounts?)\b|without (an )?(account|login)/, 'No sign-in needed', [], ['user_accounts', 'social_login', 'roles_permissions']],
  ['auth', /\b(google|gmail) (login|log-in|sign[- ]?in)\b|sign in with google/, 'Email plus Google', ['user_accounts', 'social_login']],
  ['auth', /\bmagic link\b|passwordless/, 'Magic link, no password', ['user_accounts']],
  ['design', /\b(minimal|minimalist|clean)\b/, 'Clean and minimal', []],
  ['design', /\b(bold|colou?rful|vibrant|playful)\b/, 'Bold and colourful', []],
  ['design', /\b(premium|luxury|elegant)\b/, 'Premium and elegant', []],
  ['design', /\b(corporate|professional)\b/, 'Professional and corporate', []],
  ['technical', /\bmobile[- ]first\b|\bon (their |the )?phones?\b/, 'Mostly on phones', []],
  ['deployment', /\b(vercel)\b/, 'Vercel with a managed database', []],
  ['deployment', /\b(aws|gcp|azure|my own (cloud|server))\b/, 'My own cloud (AWS / GCP)', []],
  ['existing', /\b(redesign|rebuild|replace) (my|our) (site|website|app)\b|\bexisting (site|website)\b/, 'Existing business with a site to replace', []],
  ['existing', /\b(extend|add to|modify|change) (my|our|the) (existing )?(app|application|dashboard)\b/, 'Extending an app I already have', []],
];

export function inferFromPrompt(ctx) {
  const out = {};
  for (const [topic, re, answer, on = [], off = []] of INFER) {
    if (out[topic]) continue;
    const m = ctx.text.match(re);
    if (m) {
      out[topic] = { topic, question: WRITERS[topic]?.(ctx)?.question || TOPIC_LABEL[topic], answer, values: [answer], features_on: on, features_off: off,
                     source: 'description', confidence: 'medium', evidence: m[0] };
    }
  }
  if (ctx.mode === 'frontend' && !out.auth && !ctx.features.has('user_accounts')) {
    out.auth = { topic: 'auth', question: 'Do people need to sign in?', answer: 'No sign-in needed', values: ['No sign-in needed'], features_on: [], features_off: [],
                 source: 'description', confidence: 'low', evidence: 'Website mode' };
  }
  return out;
}

/** Applicable topics, highest impact first: required ones (stage order), then optional ones. */
export function nextTopicByImpact(ctx, covered) {
  const open = TOPICS.filter((t) => !covered.has(t.id) && WRITERS[t.id](ctx) !== null).map((t) => t.id);
  return open.find((t) => TOPIC_META[t]?.required) || open[0] || null;
}

/**
 * Completeness. known = answered, delegated or inferred; skipped topics count as decided-not-to-say.
 * enough: every applicable required topic is known.
 */
export function assess(ctx, { answers = [], inferred = {}, skipped = [], asked = 0 } = {}) {
  const applicable = applicableTopics(ctx);
  const answered = new Map(answers.map((a) => [a.topic, a]));
  const state = (t) => (answered.has(t) ? (answered.get(t).delegated ? 'delegated' : 'answered') : inferred[t] ? 'inferred' : skipped.includes(t) ? 'skipped' : 'pending');
  const topics = applicable.map((t) => ({ topic: t, stage: TOPIC_META[t]?.stage, required: !!TOPIC_META[t]?.required, status: state(t) }));
  const known = (x) => ['answered', 'delegated', 'inferred'].includes(x.status);
  const weight = (x) => (x.required ? 3 : 1);
  const total = topics.reduce((n, x) => n + weight(x), 0);
  const got = topics.filter(known).reduce((n, x) => n + weight(x), 0);
  const byStage = {};
  for (const st of STAGES.filter((s) => s.id !== 'review')) {
    const mine = topics.filter((x) => x.stage === st.id);
    byStage[st.id] = {
      total: mine.length,
      known: mine.filter(known).length,
      decided: mine.filter((x) => x.status !== 'pending').length,
      requiredMissing: mine.filter((x) => x.required && !known(x)).map((x) => x.topic),
    };
  }
  const requiredMissing = topics.filter((x) => x.required && !known(x)).map((x) => x.topic);
  return {
    topics,
    byStage,
    requiredMissing,
    assumptions: topics.filter((x) => x.status === 'inferred' || x.status === 'delegated').map((x) => x.topic),
    score: total ? Math.round((100 * got) / total) : 100,
    enough: requiredMissing.length === 0,
    exhausted: asked >= MAX_QUESTIONS,
  };
}

/**
 * An answer to `changed` changed: answers that depend on it are dropped when their topic
 * no longer applies (with the reason) or flagged to re-check when their option disappeared.
 */
export function reconcile(ctx, answers, changed) {
  const kept = [];
  const dropped = [];
  const review = [];
  const dependsOn = (t, on, seen = new Set()) => {
    if (seen.has(t)) return false;
    seen.add(t);
    const deps = TOPIC_META[t]?.dependsOn || [];
    return deps.includes(on) || deps.some((d) => dependsOn(d, on, seen));
  };
  for (const a of answers) {
    if (a.topic === changed || !dependsOn(a.topic, changed)) {
      kept.push(a);
      continue;
    }
    const q = WRITERS[a.topic]?.(ctx);
    if (!q) {
      dropped.push({ topic: a.topic, answer: a.answer, reason: `No longer applies after your change to “${TOPIC_LABEL[changed]}”` });
      continue;
    }
    const labels = new Set(q.options.map((o) => o.label));
    const stillOffered = a.custom || a.delegated || (a.values || []).length === 0 || a.answer.split(', ').every((x) => labels.has(x) || x === 'None of these');
    if (stillOffered) kept.push(a);
    else {
      kept.push({ ...a, review: true });
      review.push(a.topic);
    }
  }
  return { answers: kept, dropped, review };
}

/** An AI-written question is used only when it has the shape the chat needs. */
export function validQuestion(q) {
  if (!q || typeof q.question !== 'string' || q.question.trim().length < 5 || q.question.length > 300) return false;
  if (!Array.isArray(q.options) || q.options.length < 2 || q.options.length > 8) return false;
  return q.options.every((o) => o && typeof o.label === 'string' && o.label.trim() && o.label.length <= 80);
}
