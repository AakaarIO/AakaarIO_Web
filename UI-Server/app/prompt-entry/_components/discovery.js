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
 */

import { FEATURES, PRODUCT_TYPES, featuresFor } from './blueprint';

export const TOPICS = [
  { id: 'business', label: 'Business requirements' },
  { id: 'users', label: 'Target users' },
  { id: 'features', label: 'Core features' },
  { id: 'flows', label: 'User flows' },
  { id: 'auth', label: 'Authentication' },
  { id: 'roles', label: 'Roles & permissions' },
  { id: 'database', label: 'Database structure' },
  { id: 'frontend', label: 'Frontend' },
  { id: 'design', label: 'Design preferences' },
  { id: 'apis', label: 'APIs & integrations' },
  { id: 'backend', label: 'Backend architecture' },
  { id: 'technical', label: 'Technical requirements' },
  { id: 'goals', label: 'Product goals' },
  { id: 'scale', label: 'Scalability' },
  { id: 'deployment', label: 'Deployment' },
  { id: 'constraints', label: 'Constraints' },
];

export const TOPIC_LABEL = Object.fromEntries(TOPICS.map((t) => [t.id, t.label]));

// Answering this many topics is enough to plan; the rest are optional.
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
      options: [opt('On a computer'), opt('Mostly on phones'), opt('Both, equally'), opt('Web now, a mobile app later')],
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
      options: [opt('Under 100'), opt('100 to 10,000'), opt('More than 10,000', ['realtime_updates'])],
    };
  },

  deployment() {
    return {
      question: 'Where should it be hosted?',
      why: 'Sets up environments, domains and the deploy pipeline.',
      options: [opt('Aakaar Cloud (recommended)'), opt('Vercel with a managed database'), opt('My own cloud (AWS / GCP)'), opt('Not sure yet')],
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
    email: /emails?/,
    notifications: /notification|alerts?/,
    messaging: /chat|messag/,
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
