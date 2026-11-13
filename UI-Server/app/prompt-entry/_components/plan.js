/**
 * Blueprint.io final plan
 * ----------------------------------------
 * Turns everything Blueprint.io learned — the description, the discovery
 * answers, the features and stack, and the Blueprint Agent's analysis when
 * the API is up (pages, entities, endpoints, tables) — into one structured
 * implementation plan. Canvas.io lays its screens out from `pages`, and the
 * Code section generates files from `dev`.
 *
 * Pure: same input, same plan. No network.
 */

import { PRODUCT_TYPES } from './blueprint';
import { entityIdeas } from './discovery';

const title = (s) => s.replace(/\b\w/g, (c) => c.toUpperCase());
const singular = (s) => s.replace(/ies$/, 'y').replace(/(ss)$/, '$1').replace(/s$/, '');
const pascal = (s) => singular(s).replace(/(^|\s|-)(\w)/g, (_, __, c) => c.toUpperCase()).replace(/\s+/g, '');
const kebab = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const SUBJECTS = [
  [/\bcrm\b/, 'CRM Dashboard'],
  [/admin (panel|dashboard)/, 'Admin Panel'],
  [/landing page/, 'Landing Page'],
  [/portfolio/, 'Portfolio'],
  [/\bblog\b/, 'Blog'],
  [/marketplace/, 'Marketplace'],
  [/booking|appointment/, 'Booking App'],
  [/e-?commerce|online (shop|store)/, 'Online Store'],
];

export function projectName(prompt, type, template) {
  const t = (prompt || '').toLowerCase();
  const hit = SUBJECTS.find(([re]) => re.test(t));
  if (hit) return hit[1];
  if (template?.name) return template.name;
  return title((PRODUCT_TYPES[type] || PRODUCT_TYPES.OTHER).label.split(' / ')[0]);
}

// Likely fields for common records; anything else gets a sensible default.
const FIELD_HINTS = {
  user: ['id', 'email', 'name', 'role', 'passwordHash', 'createdAt'],
  customer: ['id', 'name', 'email', 'company', 'status', 'value', 'ownerId', 'createdAt'],
  deal: ['id', 'title', 'amount', 'stage', 'customerId', 'closeDate'],
  activity: ['id', 'type', 'note', 'customerId', 'userId', 'createdAt'],
  company: ['id', 'name', 'domain', 'industry', 'size'],
  task: ['id', 'title', 'dueDate', 'done', 'assigneeId'],
  invoice: ['id', 'number', 'amount', 'status', 'customerId', 'dueDate'],
  product: ['id', 'name', 'price', 'stock', 'imageUrl', 'categoryId'],
  order: ['id', 'total', 'status', 'customerId', 'createdAt'],
  review: ['id', 'rating', 'comment', 'authorId', 'productId'],
  booking: ['id', 'startsAt', 'endsAt', 'status', 'serviceId', 'customerId'],
  service: ['id', 'name', 'duration', 'price'],
  post: ['id', 'body', 'authorId', 'createdAt'],
  comment: ['id', 'body', 'authorId', 'postId'],
  message: ['id', 'body', 'senderId', 'channelId', 'createdAt'],
  report: ['id', 'name', 'metric', 'period', 'value'],
  subscription: ['id', 'plan', 'status', 'renewsAt', 'customerId'],
  team: ['id', 'name', 'ownerId'],
  listing: ['id', 'title', 'price', 'sellerId', 'status'],
  shipment: ['id', 'trackingCode', 'status', 'driverId', 'eta'],
};

function fieldsFor(name) {
  const key = singular(name.toLowerCase()).split(' ').pop();
  return FIELD_HINTS[key] || ['id', 'name', 'status', 'createdAt', 'updatedAt'];
}

const answerOf = (answers, topic) => answers.find((a) => a.topic === topic);
const valuesOf = (answers, topic) => answerOf(answers, topic)?.values || [];

// Pages for a chosen prompt-entry template. Without this, every website
// (portfolio, shop, clinic) was planned as the same four marketing pages.
const TEMPLATE_PAGES = {
  saas: [
    { name: 'Home', path: '/', sections: ['Headline and trial', 'Three features', 'Customer names', 'Pricing tiers'] },
    { name: 'Product', path: '/product', sections: ['Who it is for', 'Feature detail', 'How a team uses it'] },
    { name: 'Pricing', path: '/pricing', sections: ['Three tiers', 'What is included', 'Questions'] },
    { name: 'Contact', path: '/contact', sections: ['Book a demo', 'Company details'] },
  ],
  ecommerce: [
    { name: 'Shop', path: '/', sections: ['Studio headline', 'Category chips', 'Product grid'] },
    { name: 'Product', path: '/product', sections: ['Piece photo', 'Name and price', 'Add to bag'] },
    { name: 'Cart', path: '/cart', sections: ['Line items', 'Shipping note', 'Checkout'] },
  ],
  portfolio: [
    { name: 'Home', path: '/', sections: ['Name and role', 'Selected work', 'Skills', 'Contact'] },
    { name: 'Work', path: '/work', sections: ['Project grid', 'Outcome of each project'] },
    { name: 'About', path: '/about', sections: ['Short biography', 'Selected clients'] },
    { name: 'Contact', path: '/contact', sections: ['Name, email, message'] },
  ],
  blog: [
    { name: 'Home', path: '/', sections: ['Featured essay', 'Article grid', 'Topics', 'Email sign-up'] },
    { name: 'Article', path: '/article', sections: ['Title and standfirst', 'Essay', 'More to read'] },
    { name: 'About', path: '/about', sections: ['Author note', 'What they cover'] },
  ],
  agency: [
    { name: 'Home', path: '/', sections: ['Studio headline', 'Three services', 'Two case studies', 'Start a project'] },
    { name: 'Work', path: '/work', sections: ['Case study', 'Client and result'] },
    { name: 'Contact', path: '/contact', sections: ['Project form', 'Studio details'] },
  ],
  restaurant: [
    { name: 'Home', path: '/', sections: ['Cuisine and neighbourhood', 'Reserve a table'] },
    { name: 'Menu', path: '/menu', sections: ['Small plates', 'Mains', 'Dessert'] },
    { name: 'Reserve', path: '/reserve', sections: ['Date and time', 'Party size', 'Name'] },
  ],
  travel: [
    { name: 'Trips', path: '/', sections: ['Search by month', 'Six destinations', 'Sample itineraries'] },
    { name: 'Trip', path: '/trip', sections: ['Place and price', 'Day by day', 'Book'] },
    { name: 'Book', path: '/book', sections: ['Dates', 'Travellers', 'Email'] },
  ],
  health: [
    { name: 'Home', path: '/', sections: ['Who we treat', 'Four services', 'Book a visit'] },
    { name: 'Team', path: '/team', sections: ['Three practitioners', 'What each focuses on'] },
    { name: 'Book', path: '/book', sections: ['Service', 'Preferred day', 'Time'] },
  ],
};

function derivePages(type, entities, featureIds, mode, template) {
  if (mode === 'backend') return [];
  if (type === 'CONTENT_SITE') {
    const shaped = template && TEMPLATE_PAGES[template.id];
    if (shaped) return shaped.map((page) => ({ ...page, sections: [...page.sections] }));
    // A catalog template names its own pages; the first one is the home page.
    if (template?.pages?.length) {
      return template.pages.slice(0, 8).map((name, i) => ({
        name,
        path: i === 0 ? '/' : `/${kebab(name)}`,
        sections: i === 0 ? ['Hero', 'Highlights', 'Call to action'] : [`${name} content`],
      }));
    }
    const pages = [
      { name: 'Home', path: '/', sections: ['Hero', 'Highlights', 'Testimonials', 'Call to action'] },
      { name: 'About', path: '/about', sections: ['Story', 'Team'] },
      { name: 'Services', path: '/services', sections: ['Service grid', 'Pricing'] },
      { name: 'Contact', path: '/contact', sections: ['Contact form', 'Map & details'] },
    ];
    if (featureIds.includes('blog_cms')) pages.splice(3, 0, { name: 'Blog', path: '/blog', sections: ['Article list', 'Categories'] });
    return pages;
  }
  const pages = [{ name: 'Dashboard', path: '/', sections: ['KPI cards', 'Main chart', 'Recent activity', 'Data table'] }];
  for (const e of entities.filter((x) => x.name !== 'User').slice(0, 4)) {
    pages.push({ name: e.name, path: `/${kebab(e.name)}`, sections: [`${e.name} table`, 'Filters', `New ${singular(e.name).toLowerCase()} form`] });
  }
  if (featureIds.includes('analytics')) pages.push({ name: 'Analytics', path: '/analytics', sections: ['Charts', 'Date range', 'Export'] });
  pages.push({ name: 'Settings', path: '/settings', sections: ['Profile', 'Team & roles', 'Billing'] });
  if (featureIds.includes('user_accounts')) pages.push({ name: 'Sign in', path: '/login', sections: ['Sign-in form', 'Social sign-in'] });
  return pages;
}

function deriveEndpoints(entities, featureIds) {
  const out = [];
  if (featureIds.includes('user_accounts')) {
    out.push(
      { method: 'POST', path: '/api/auth/register', description: 'Create an account' },
      { method: 'POST', path: '/api/auth/login', description: 'Sign in, returns a session token' },
      { method: 'POST', path: '/api/auth/logout', description: 'End the session' },
      { method: 'GET', path: '/api/auth/me', description: 'The signed-in user' }
    );
  }
  for (const e of entities.filter((x) => x.name !== 'User')) {
    const base = `/api/${kebab(e.name)}`;
    out.push(
      { method: 'GET', path: base, description: `List ${e.name.toLowerCase()} (search, filter, paginate)` },
      { method: 'POST', path: base, description: `Create a ${singular(e.name).toLowerCase()}` },
      { method: 'PATCH', path: `${base}/:id`, description: `Update a ${singular(e.name).toLowerCase()}` },
      { method: 'DELETE', path: `${base}/:id`, description: `Delete a ${singular(e.name).toLowerCase()}` }
    );
  }
  if (featureIds.includes('analytics')) out.push({ method: 'GET', path: '/api/analytics/overview', description: 'KPIs and chart series' });
  if (featureIds.includes('payments') || featureIds.includes('subscriptions')) {
    out.push({ method: 'POST', path: '/api/billing/checkout', description: 'Start a Stripe checkout' }, { method: 'POST', path: '/api/webhooks/stripe', description: 'Stripe events' });
  }
  return out;
}

/**
 * buildPlan({ prompt, mode, type, template, answers, features, stack, ai })
 *   features: [{ id, label }]   stack: [{ id, name, role }]   ai: normalised Blueprint Agent data or null
 */
export function buildPlan({ prompt, mode, type, template, answers, features, stack, ai }) {
  const typeInfo = PRODUCT_TYPES[type] || PRODUCT_TYPES.OTHER;
  const name = projectName(prompt, type, template);
  const featureIds = features.map((f) => f.id);
  const a = (topic) => answerOf(answers, topic)?.answer || '';
  const text = (prompt || '').toLowerCase();

  // ── Data ──
  let entities;
  if (ai?.entities?.length) {
    entities = ai.entities.filter((e) => !e.isJoin).map((e) => ({ name: e.name, fields: e.fields.length ? e.fields : fieldsFor(e.name) }));
  } else {
    const picked = valuesOf(answers, 'database');
    const names = picked.length ? picked : entityIdeas(type, text).slice(0, 3);
    entities = names.map((n) => ({ name: n, fields: fieldsFor(n) }));
    if (featureIds.includes('user_accounts')) entities.unshift({ name: 'User', fields: fieldsFor('user') });
  }

  const pages = ai?.pages?.length
    ? ai.pages.map((p) => ({ name: p.name, path: p.path, sections: [] }))
    : derivePages(type, entities, featureIds, mode, template);
  const endpoints = ai?.endpoints?.length ? ai.endpoints : deriveEndpoints(entities, featureIds);

  // ── People ──
  const users = a('users') || (type === 'CONTENT_SITE' ? 'Visitors and prospective customers' : 'The team running the business');
  const rolesAnswer = a('roles');
  const roles = /no sign-in/i.test(a('auth'))
    ? [{ name: 'Visitor', can: 'Browse every public page' }]
    : /manager/i.test(rolesAnswer)
      ? [
          { name: 'Admin', can: 'Everything, including billing and roles' },
          { name: 'Manager', can: 'Manage records and see team reports' },
          { name: 'Member', can: 'Work on their own records' },
        ]
      : /admin/i.test(rolesAnswer)
        ? [
            { name: 'Admin', can: 'Manage users, settings and all data' },
            { name: 'Member', can: 'Create and edit day-to-day records' },
          ]
        : [{ name: 'User', can: 'Full access to their workspace' }];

  // ── Flows ──
  const firstFlow = a('flows') || 'Sign in and see an overview';
  const flows = [
    { name: firstFlow, steps: featureIds.includes('user_accounts') ? ['Sign in', 'Land on the dashboard', firstFlow.replace(/^sign in and /i, '')] : ['Open the site', firstFlow] },
    ...entities
      .filter((e) => e.name !== 'User')
      .slice(0, 2)
      .map((e) => ({ name: `Manage ${e.name.toLowerCase()}`, steps: [`Open ${e.name}`, 'Search or filter', `Add or edit a ${singular(e.name).toLowerCase()}`, 'Save — list updates'] })),
  ];

  // ── Stack by layer ──
  const byRole = (re) => stack.filter((s) => re.test(`${s.id} ${s.role}`)).map((s) => ({ name: s.name, detail: s.role }));
  const integrations = valuesOf(answers, 'apis');
  const integrationItems = [
    ...byRole(/stripe|resend|mapbox|cloudinary|meilisearch|auth0|chartjs|socketio|redis/),
    ...(integrations.includes('slack') ? [{ name: 'Slack', detail: 'Alerts to a channel' }] : []),
    ...(integrations.includes('calendar') ? [{ name: 'Google Calendar', detail: 'Two-way calendar sync' }] : []),
  ];

  const jobs = valuesOf(answers, 'backend');
  const scale = a('scale');
  const big = /10,000\+|more than 10,000/i.test(scale);
  const deploy = a('deployment') || 'Aakaar Cloud (recommended)';
  const dark = /dark/.test(text) || /dark/i.test(a('design'));
  const designFeel = a('design') || (dark ? 'Dark and modern' : 'Light and clean');

  const components = [
    ...(type === 'CONTENT_SITE' ? ['Navbar', 'Hero', 'Footer'] : ['App shell', 'Sidebar', 'Topbar']),
    ...(featureIds.includes('analytics') ? ['KPI card', 'Chart'] : []),
    'Data table',
    'Form',
    'Modal',
    ...(featureIds.includes('user_accounts') ? ['Sign-in form'] : []),
    'Toast',
    'Empty state',
  ];

  const modules = [
    ...(featureIds.includes('user_accounts') ? ['auth'] : []),
    ...entities.map((e) => kebab(e.name)),
    ...(featureIds.includes('analytics') ? ['analytics'] : []),
    ...(featureIds.some((f) => ['payments', 'subscriptions'].includes(f)) ? ['billing'] : []),
    ...(featureIds.some((f) => ['email', 'notifications'].includes(f)) ? ['notifications'] : []),
    ...(jobs.includes('jobs') ? ['jobs'] : []),
  ];

  const colors = dark
    ? [
        { name: 'Background', hex: '#0A0A0B' },
        { name: 'Surface', hex: '#131418' },
        { name: 'Border', hex: '#26272C' },
        { name: 'Text', hex: '#EDEDED' },
        { name: 'Muted', hex: '#A0A0A8' },
        { name: 'Accent', hex: '#FF6B00' },
      ]
    : [
        { name: 'Background', hex: '#FFFFFF' },
        { name: 'Surface', hex: '#F6F6F7' },
        { name: 'Border', hex: '#E4E4E7' },
        { name: 'Text', hex: '#111113' },
        { name: 'Muted', hex: '#6B6B73' },
        { name: 'Accent', hex: '#FF6B00' },
      ];

  const coreEntities = entities.filter((e) => e.name !== 'User');
  return {
    version: 1,
    name,
    mode,
    type,
    typeLabel: typeInfo.label,
    source: ai ? 'agent' : 'builtin',
    createdAt: Date.now(),

    overview: {
      description: `${name} — ${typeInfo.blurb.charAt(0).toLowerCase()}${typeInfo.blurb.slice(1)}`,
      prompt,
      objective: a('business') || (prompt || '').split(/[.\n]/)[0].trim() || 'Give the business one place to run its day-to-day work.',
      goal: a('goals') || 'Launch a first version quickly and learn from real use.',
      targetUsers: users,
    },

    requirements: {
      coreFeatures: features.map((f) => ({ id: f.id, label: f.label })),
      functional: [
        ...(featureIds.includes('user_accounts') ? ['People sign in securely and stay signed in across visits.'] : []),
        ...coreEntities.map((e) => `Create, view, search, edit and delete ${e.name.toLowerCase()}.`),
        ...(featureIds.includes('analytics') ? ['See key numbers and trends on charts, filterable by date.'] : []),
        ...(featureIds.includes('roles_permissions') ? ['Each role only sees and changes what it is allowed to.'] : []),
        ...(featureIds.includes('email') ? ['Send transactional emails (welcome, reset password, reminders).'] : []),
        'Every screen works with keyboard and screen readers.',
      ],
      flows,
      roles,
    },

    tech: {
      frontend: byRole(/react|typescript|tailwind/).concat(mode === 'backend' ? [] : [{ name: 'Next.js', detail: 'Routing and server rendering' }]),
      backend: byRole(/node|express|zod/),
      database: byRole(/prisma|postgres|redis/),
      auth: featureIds.includes('user_accounts')
        ? [{ name: a('auth') || 'Email and password', detail: 'JWT sessions, hashed passwords, reset by email' }].concat(
            featureIds.includes('social_login') ? [{ name: 'Google sign-in', detail: 'OAuth via Auth0' }] : []
          )
        : [{ name: 'None', detail: 'Public site, no accounts' }],
      apis: [{ name: 'REST + JSON', detail: `${endpoints.length} endpoints, validated with Zod` }],
      integrations: integrationItems.length ? integrationItems : [{ name: 'None yet', detail: 'Can be added from the Code section' }],
    },

    system: {
      services: [
        ...(mode !== 'backend' ? [{ name: 'Web app', detail: 'Next.js + React, rendered at the edge' }] : []),
        ...(mode !== 'frontend' ? [{ name: 'API server', detail: 'Node.js + Express, stateless' }] : []),
        { name: 'Database', detail: 'PostgreSQL via Prisma' },
        ...(jobs.includes('jobs') || jobs.includes('emails') ? [{ name: 'Worker', detail: 'Background jobs and schedules' }] : []),
        ...(big || jobs.includes('realtime') ? [{ name: 'Cache / pub-sub', detail: 'Redis' }] : []),
      ],
      dataFlow: [
        'The browser renders screens and calls the API with a session token.',
        'The API checks the token and the role, validates input, then reads or writes through Prisma.',
        'PostgreSQL stores the data; changes are returned to the browser as JSON.',
        ...(jobs.includes('realtime') ? ['Live changes are pushed to open screens over Socket.IO.'] : []),
        ...(jobs.includes('emails') ? ['The worker sends emails and reminders from a queue.'] : []),
      ],
      apiCommunication: ['HTTPS REST with JSON bodies', 'Bearer JWT in the Authorization header', 'Consistent error shape: { error, detail }'],
      infrastructure: [
        deploy,
        big ? 'Autoscaling API containers behind a load balancer' : 'One API container, scaled when needed',
        'Managed PostgreSQL with daily backups',
        'CDN for static assets and images',
      ],
      deployment: ['Preview environment for every change', 'Staging, then production', 'CI runs type checks and tests before each deploy'],
    },

    dev: {
      features: features.map((f) => f.label),
      components,
      modules,
      entities,
      endpoints,
      dependencies: stack.map((s) => s.name),
    },

    design: {
      direction: designFeel,
      theme: dark ? 'dark' : 'light',
      layout: type === 'CONTENT_SITE' ? 'Top navigation, full-width sections' : 'Sidebar app shell with a top bar and a 12-column content grid',
      components,
      typography: 'Geist for interface text, Geist Mono for numbers and code',
      colors,
      responsive: a('technical') || 'Both, equally',
    },

    roadmap: [
      {
        phase: 'Phase 1',
        title: 'Foundation',
        items: [
          'App shell, navigation and design tokens',
          ...(featureIds.includes('user_accounts') ? ['Sign-in and accounts'] : []),
          `Database schema: ${entities.map((e) => e.name).join(', ')}`,
          ...(coreEntities[0] ? [`${coreEntities[0].name} screens and API`] : []),
        ],
      },
      {
        phase: 'Phase 2',
        title: 'Core features',
        items: [
          ...coreEntities.slice(1).map((e) => `${e.name} screens and API`),
          ...features.filter((f) => !['user_accounts', 'social_login'].includes(f.id)).slice(0, 4).map((f) => f.label),
        ],
      },
      {
        phase: 'Phase 3',
        title: 'Integrations & polish',
        items: [
          ...(integrationItems.length ? integrationItems.map((i) => `Connect ${i.name}`) : ['Empty states and onboarding']),
          'Performance pass and accessibility review',
        ],
      },
      { phase: 'Testing', title: 'Quality', items: ['Unit tests for every API module', 'End-to-end tests for the main flows', 'Accessibility and responsive checks'] },
      { phase: 'Deployment', title: 'Launch', items: [`Host on ${deploy.replace(/ \(recommended\)/, '')}`, 'Environment variables and secrets', 'Monitoring and error alerts'] },
    ],

    pages,
    answers: answers.map(({ topic, question, answer }) => ({ topic, question, answer })),
    constraints: valuesOf(answers, 'constraints'),
  };
}

// Section list for navigation in the plan view.
export const PLAN_SECTIONS = [
  { id: 'overview', label: 'Project overview' },
  { id: 'requirements', label: 'Product requirements' },
  { id: 'tech', label: 'Technical architecture' },
  { id: 'system', label: 'System architecture' },
  { id: 'dev', label: 'Development plan' },
  { id: 'design', label: 'Design system' },
  { id: 'roadmap', label: 'Implementation roadmap' },
];

export { pascal, kebab, singular };
