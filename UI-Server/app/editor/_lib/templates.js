// Professional section & component templates for the Templates panel's
// Library. Original designs in a modern-SaaS style, built only from the
// element types the canvas renders (container / text / button / input /
// logo) with inline `css`, so they're fully editable on the canvas and
// export cleanly through toTailwind. Same item shape as LIBRARY_COMPONENTS:
// a root container plus one level of children positioned relative to it.
//
// The accent is the live brand colour (var(--c-main)), so every template
// follows the project's theme.

import { FONTS, fontStack } from './fonts.js';

const ACC = 'var(--c-main, #ff6b00)';
const ACC_SOFT = 'color-mix(in srgb, var(--c-main, #ff6b00) 12%, transparent)';
const ACC_LINE = 'color-mix(in srgb, var(--c-main, #ff6b00) 45%, transparent)';

const L = { bg: '#ffffff', surface: '#f8fafc', border: '#e2e8f0', text: '#0f172a', muted: '#64748b' };
const D = { bg: '#0b0d12', surface: '#12151c', border: '#232733', text: '#f8fafc', muted: '#94a3b8' };

// --- element helpers --------------------------------------------------------
const el = (type, x, y, width, height, content, css) => ({ type, x, y, width, height, content: content ?? '', style: '', css: css || {} });
const box = (x, y, w, h, css) => el('container', x, y, w, h, '', css);
const txt = (x, y, w, h, content, css) => el('text', x, y, w, h, content, { lineHeight: 1.4, ...css });
const btn = (x, y, w, h, content, css) => el('button', x, y, w, h, content, { borderRadius: 12, fontSize: 15, fontWeight: 600, ...css });
const input = (x, y, w, h, content, t) => el('input', x, y, w, h, content, { background: t.surface, borderWidth: 1, borderStyle: 'solid', borderColor: t.border, borderRadius: 10, color: t.text });
const logo = (x, y, w, h, content, color) => el('logo', x, y, w, h, content, { color });

const primary = (x, y, w, h, label) => btn(x, y, w, h, label, { background: ACC, color: '#ffffff' });
const outline = (x, y, w, h, label, t) => btn(x, y, w, h, label, { color: t.text, borderWidth: 1, borderStyle: 'solid', borderColor: t.border, background: 'transparent' });
const heading = (x, y, w, h, content, t, size = 44, align = 'left') => txt(x, y, w, h, content, { fontSize: size, fontWeight: 800, color: t.text, lineHeight: 1.1, letterSpacing: '-0.02em', textAlign: align });
const body = (x, y, w, h, content, t, size = 17, align = 'left') => txt(x, y, w, h, content, { fontSize: size, color: t.muted, lineHeight: 1.55, textAlign: align });
const eyebrow = (x, y, w, content, align = 'left') => txt(x, y, w, 20, content, { fontSize: 12, fontWeight: 700, letterSpacing: '0.16em', color: ACC, textAlign: align });
const card = (x, y, w, h, t, extra) => box(x, y, w, h, { background: t.surface, borderWidth: 1, borderStyle: 'solid', borderColor: t.border, borderRadius: 18, ...extra });
const icon = (x, y, size = 44) => box(x, y, size, size, { background: ACC_SOFT, borderWidth: 1, borderStyle: 'solid', borderColor: ACC_LINE, borderRadius: 12 });

const section = (key, name, category, width, height, background, elements, extra = {}) => ({
  key: `tpl-${key}`,
  name,
  category,
  type: 'container',
  width,
  height,
  style: '',
  content: '',
  css: { background, overflow: 'hidden', ...extra },
  elements,
});
// A standalone component (no wrapper) — e.g. a single button.
const single = (key, name, category, item) => ({ key: `tpl-${key}`, name, category, ...item });

// --- Navigation -------------------------------------------------------------
const NAV = [
  section('nav-light', 'Navbar · Light', 'navigation', 1200, 76, L.bg, [
    logo(40, 22, 130, 32, 'Northwind', L.text),
    txt(420, 27, 90, 22, 'Product', { fontSize: 15, fontWeight: 500, color: L.muted }),
    txt(510, 27, 90, 22, 'Solutions', { fontSize: 15, fontWeight: 500, color: L.muted }),
    txt(610, 27, 80, 22, 'Pricing', { fontSize: 15, fontWeight: 500, color: L.muted }),
    txt(690, 27, 70, 22, 'Docs', { fontSize: 15, fontWeight: 500, color: L.muted }),
    txt(930, 27, 70, 22, 'Sign in', { fontSize: 15, fontWeight: 600, color: L.text }),
    primary(1010, 16, 150, 44, 'Get started'),
  ], { borderBottom: `1px solid ${L.border}` }),
  section('nav-dark-pill', 'Navbar · Floating pill', 'navigation', 1200, 100, D.bg, [
    box(40, 18, 1120, 64, { background: D.surface, borderWidth: 1, borderStyle: 'solid', borderColor: D.border, borderRadius: 999 }),
    logo(72, 34, 120, 32, 'Orbit', D.text),
    txt(450, 39, 80, 22, 'Features', { fontSize: 14, fontWeight: 500, color: D.muted }),
    txt(540, 39, 80, 22, 'Customers', { fontSize: 14, fontWeight: 500, color: D.muted }),
    txt(640, 39, 70, 22, 'Pricing', { fontSize: 14, fontWeight: 500, color: D.muted }),
    btn(990, 30, 150, 40, 'Book a demo', { background: ACC, color: '#ffffff', borderRadius: 999, fontSize: 14 }),
  ]),
];

// --- Hero -------------------------------------------------------------------
const HERO = [
  section('hero-centered', 'Hero · Centered', 'hero', 1200, 620, L.bg, [
    box(495, 84, 210, 32, { background: ACC_SOFT, borderRadius: 999 }),
    txt(495, 90, 210, 20, 'New · AI workflows are live', { fontSize: 13, fontWeight: 600, color: ACC, textAlign: 'center' }),
    heading(160, 140, 880, 150, 'Build the product your customers keep asking for', L, 60, 'center'),
    body(250, 310, 700, 60, 'Plan, design and ship in one workspace. Your team moves from idea to production without the hand-offs.', L, 19, 'center'),
    primary(425, 400, 170, 54, 'Start for free'),
    outline(608, 400, 168, 54, 'Book a demo', L),
    txt(300, 490, 600, 22, 'Trusted by 2,000+ product teams worldwide', { fontSize: 14, color: L.muted, textAlign: 'center' }),
  ]),
  section('hero-split-dark', 'Hero · Split with preview', 'hero', 1200, 640, D.bg, [
    eyebrow(80, 150, 300, 'ANALYTICS PLATFORM'),
    heading(80, 182, 520, 170, 'Every metric that matters, in real time', D, 54),
    body(80, 362, 480, 84, 'Connect your stack in minutes and give every team one source of truth for growth.', D, 18),
    primary(80, 470, 172, 54, 'Get started'),
    outline(266, 470, 156, 54, 'Live demo', D),
    card(660, 110, 460, 420, D, { borderRadius: 22 }),
    box(690, 140, 130, 14, { background: D.border, borderRadius: 6 }),
    box(690, 176, 190, 74, { background: '#171b24', borderRadius: 12 }),
    box(900, 176, 190, 74, { background: '#171b24', borderRadius: 12 }),
    txt(706, 190, 150, 18, 'Revenue', { fontSize: 12, color: D.muted }),
    txt(706, 210, 150, 30, '$84.2k', { fontSize: 24, fontWeight: 800, color: D.text }),
    txt(916, 190, 150, 18, 'Active users', { fontSize: 12, color: D.muted }),
    txt(916, 210, 150, 30, '12,480', { fontSize: 24, fontWeight: 800, color: D.text }),
    box(690, 270, 400, 230, { background: `linear-gradient(180deg, ${ACC_SOFT}, transparent)`, borderRadius: 14, borderWidth: 1, borderStyle: 'solid', borderColor: D.border }),
  ]),
  section('hero-waitlist', 'Hero · Waitlist', 'hero', 1200, 560, `linear-gradient(180deg, ${ACC_SOFT}, ${L.bg} 70%)`, [
    eyebrow(300, 120, 600, 'LAUNCHING THIS SPRING', 'center'),
    heading(200, 156, 800, 130, 'The calmer way to run your whole business', L, 56, 'center'),
    body(270, 300, 660, 56, 'Join the waitlist and be first in line when we open the doors.', L, 19, 'center'),
    input(330, 386, 360, 56, 'you@company.com', L),
    primary(702, 386, 168, 56, 'Join waitlist'),
    txt(330, 456, 540, 20, 'No spam. Unsubscribe any time.', { fontSize: 13, color: L.muted, textAlign: 'center' }),
  ]),
];

// --- Features ---------------------------------------------------------------
const featureCard = (x, y, t, title, desc, w = 320, h = 230) => [
  card(x, y, w, h, t),
  icon(x + 28, y + 28),
  txt(x + 28, y + 92, w - 56, 28, title, { fontSize: 19, fontWeight: 700, color: t.text }),
  body(x + 28, y + 128, w - 56, 72, desc, t, 15),
];
const FEATURES = [
  section('features-3col', 'Features · Three columns', 'features', 1200, 560, L.bg, [
    eyebrow(300, 70, 600, 'WHY TEAMS SWITCH', 'center'),
    heading(250, 100, 700, 60, 'Everything you need to ship faster', L, 40, 'center'),
    body(300, 168, 600, 50, 'Fewer tools, fewer meetings, more time building what matters.', L, 18, 'center'),
    ...featureCard(80, 260, L, 'Plan together', 'Roadmaps, docs and specs in one place your whole team can edit.'),
    ...featureCard(440, 260, L, 'Design in context', 'Wireframes and UI live next to the plan, never out of date.'),
    ...featureCard(800, 260, L, 'Ship with confidence', 'Preview environments and one-click deploys for every change.'),
  ]),
  section('features-grid-dark', 'Features · Grid', 'features', 1200, 700, D.bg, [
    heading(80, 70, 600, 110, 'Built for speed. Designed for scale.', D, 42),
    body(780, 80, 340, 90, 'Six reasons the fastest-growing teams build on our platform.', D, 17),
    ...featureCard(80, 220, D, 'Instant sync', 'Changes appear for every teammate in milliseconds.', 330, 210),
    ...featureCard(435, 220, D, 'Granular roles', 'Control exactly who can view, edit and publish.', 330, 210),
    ...featureCard(790, 220, D, 'Audit history', 'Every change is tracked and reversible.', 330, 210),
    ...featureCard(80, 450, D, 'Global edge', 'Served from 300+ locations close to your users.', 330, 210),
    ...featureCard(435, 450, D, 'Integrations', 'Connect Slack, GitHub, Stripe and 100+ more.', 330, 210),
    ...featureCard(790, 450, D, 'SOC 2 ready', 'Enterprise-grade security from day one.', 330, 210),
  ]),
  section('features-split', 'Features · Split list', 'features', 1200, 520, L.surface, [
    eyebrow(80, 120, 300, 'HOW IT WORKS'),
    heading(80, 150, 460, 120, 'From idea to launch in three steps', L, 42),
    body(80, 290, 440, 80, 'A guided workflow that turns a rough brief into a production-ready product.', L, 17),
    primary(80, 390, 170, 52, 'See it in action'),
    ...[['01', 'Describe it', 'Tell us what you are building in plain words.'], ['02', 'Shape it', 'Refine screens and flows on a live canvas.'], ['03', 'Ship it', 'Deploy to production with one click.']].flatMap(([n, t, d], i) => [
      card(640, 90 + i * 118, 480, 100, L, { background: L.bg }),
      txt(668, 118 + i * 118, 50, 40, n, { fontSize: 26, fontWeight: 800, color: ACC }),
      txt(730, 112 + i * 118, 360, 26, t, { fontSize: 18, fontWeight: 700, color: L.text }),
      body(730, 142 + i * 118, 360, 26, d, L, 15),
    ]),
  ]),
];

// --- Pricing ----------------------------------------------------------------
const tier = (x, t, name, price, desc, feats, featured) => [
  card(x, 200, 320, 470, t, featured ? { borderColor: ACC, borderWidth: 2, background: t === L ? '#ffffff' : t.surface, boxShadow: '0 20px 50px rgba(15,23,42,0.12)' } : {}),
  ...(featured ? [box(x + 186, 222, 112, 26, { background: ACC, borderRadius: 999 }), txt(x + 186, 226, 112, 18, 'Most popular', { fontSize: 12, fontWeight: 700, color: '#ffffff', textAlign: 'center' })] : []),
  txt(x + 30, 230, 200, 26, name, { fontSize: 18, fontWeight: 700, color: t.text }),
  txt(x + 30, 268, 160, 56, price, { fontSize: 44, fontWeight: 800, color: t.text, lineHeight: 1.1 }),
  txt(x + 30 + price.length * 26, 292, 80, 22, '/month', { fontSize: 14, color: t.muted }),
  body(x + 30, 330, 260, 44, desc, t, 14),
  ...feats.map((f, i) => txt(x + 30, 394 + i * 34, 260, 24, `✓  ${f}`, { fontSize: 15, color: t.text })),
  featured ? primary(x + 30, 590, 260, 52, 'Start free trial') : outline(x + 30, 590, 260, 52, 'Choose plan', t),
];
const PRICING = [
  section('pricing-3tier', 'Pricing · Three tiers', 'pricing', 1200, 720, L.bg, [
    eyebrow(300, 70, 600, 'PRICING', 'center'),
    heading(250, 100, 700, 56, 'Simple plans that grow with you', L, 40, 'center'),
    body(300, 160, 600, 28, 'Start free. Upgrade when your team is ready.', L, 17, 'center'),
    ...tier(80, L, 'Starter', '$0', 'For individuals getting started.', ['1 project', 'Community support', 'Basic analytics']),
    ...tier(440, L, 'Pro', '$29', 'For growing teams that ship weekly.', ['Unlimited projects', 'Priority support', 'Advanced analytics', 'Custom domains'], true),
    ...tier(800, L, 'Business', '$99', 'For organisations with advanced needs.', ['SSO & SAML', 'Audit logs', 'Dedicated manager']),
  ]),
  section('pricing-dark', 'Pricing · Dark', 'pricing', 1200, 720, D.bg, [
    heading(250, 90, 700, 56, 'Pricing built for builders', D, 40, 'center'),
    body(300, 152, 600, 28, 'Every plan includes unlimited collaborators.', D, 17, 'center'),
    ...tier(80, D, 'Hobby', '$9', 'Side projects and experiments.', ['3 projects', 'Email support', '10 GB storage']),
    ...tier(440, D, 'Team', '$49', 'For product teams moving fast.', ['Unlimited projects', 'Live collaboration', 'Version history', 'Integrations'], true),
    ...tier(800, D, 'Scale', '$199', 'Security and control at scale.', ['SSO', 'Audit logs', '99.99% SLA']),
  ]),
];

// --- Testimonials -----------------------------------------------------------
const quote = (x, y, t, text, name, role, w = 330) => [
  card(x, y, w, 250, t),
  txt(x + 28, y + 26, 200, 22, '★★★★★', { fontSize: 16, color: ACC, letterSpacing: '0.1em' }),
  txt(x + 28, y + 60, w - 56, 110, text, { fontSize: 16, color: t.text, lineHeight: 1.55 }),
  box(x + 28, y + 186, 40, 40, { background: ACC_SOFT, borderRadius: 999, borderWidth: 1, borderStyle: 'solid', borderColor: ACC_LINE }),
  txt(x + 80, y + 186, 220, 22, name, { fontSize: 15, fontWeight: 700, color: t.text }),
  txt(x + 80, y + 206, 220, 20, role, { fontSize: 13, color: t.muted }),
];
const TESTIMONIALS = [
  section('testimonials-cards', 'Testimonials · Cards', 'testimonials', 1200, 520, L.surface, [
    heading(250, 70, 700, 56, 'Loved by fast-moving teams', L, 40, 'center'),
    body(300, 132, 600, 28, 'Don’t take our word for it — here’s what customers say.', L, 17, 'center'),
    ...quote(80, 210, L, '“We cut our release cycle from three weeks to four days. It changed how the whole company works.”', 'Maya Chen', 'VP Product, Lumen'),
    ...quote(435, 210, L, '“The first tool our designers and engineers both genuinely enjoy using every day.”', 'Daniel Ortiz', 'CTO, Fieldnote'),
    ...quote(790, 210, L, '“Onboarding took an afternoon. Within a month it was the centre of our workflow.”', 'Priya Nair', 'Founder, Tandem'),
  ]),
  section('testimonial-spotlight', 'Testimonial · Spotlight', 'testimonials', 1200, 460, D.bg, [
    txt(560, 70, 80, 70, '“', { fontSize: 96, fontWeight: 800, color: ACC, textAlign: 'center', lineHeight: 1 }),
    txt(180, 150, 840, 140, 'It’s the rare product that makes a team faster and calmer at the same time. We can’t imagine going back.', { fontSize: 30, fontWeight: 600, color: D.text, textAlign: 'center', lineHeight: 1.35 }),
    box(570, 320, 60, 60, { background: ACC_SOFT, borderRadius: 999, borderWidth: 1, borderStyle: 'solid', borderColor: ACC_LINE }),
    txt(400, 392, 400, 24, 'Elena Rossi', { fontSize: 17, fontWeight: 700, color: D.text, textAlign: 'center' }),
    txt(400, 418, 400, 20, 'Head of Engineering, Atlas', { fontSize: 14, color: D.muted, textAlign: 'center' }),
  ]),
];

// --- FAQ --------------------------------------------------------------------
const FAQS = [
  ['How long does setup take?', 'Most teams are up and running in under ten minutes.'],
  ['Can I cancel any time?', 'Yes — plans are month to month and you can cancel in one click.'],
  ['Do you offer discounts for startups?', 'Eligible startups get 50% off for their first year.'],
  ['Is my data secure?', 'Data is encrypted in transit and at rest, and we are SOC 2 compliant.'],
  ['Can I import my existing projects?', 'Yes — import from Figma, Notion, Jira and more.'],
];
const FAQ = [
  section('faq-accordion', 'FAQ · Accordion', 'faq', 1000, 640, L.bg, [
    heading(150, 70, 700, 56, 'Frequently asked questions', L, 40, 'center'),
    body(200, 132, 600, 28, 'Can’t find what you need? Our team is happy to help.', L, 17, 'center'),
    ...FAQS.flatMap(([q], i) => [
      card(120, 200 + i * 80, 760, 64, L, { background: i === 0 ? L.surface : L.bg, borderRadius: 14 }),
      txt(148, 220 + i * 80, 640, 24, q, { fontSize: 17, fontWeight: 600, color: L.text }),
      txt(830, 216 + i * 80, 30, 30, i === 0 ? '−' : '+', { fontSize: 24, fontWeight: 500, color: ACC, textAlign: 'center' }),
    ]),
  ]),
  section('faq-two-col', 'FAQ · Two column', 'faq', 1200, 560, D.bg, [
    eyebrow(80, 90, 300, 'SUPPORT'),
    heading(80, 122, 380, 120, 'Questions, answered', D, 42),
    body(80, 262, 360, 80, 'Everything you need to know about the product and billing.', D, 17),
    primary(80, 370, 170, 52, 'Contact support'),
    ...FAQS.slice(0, 4).flatMap(([q, aText], i) => [
      txt(560, 90 + i * 105, 560, 26, q, { fontSize: 18, fontWeight: 700, color: D.text }),
      body(560, 122 + i * 105, 560, 48, aText, D, 15),
      ...(i < 3 ? [box(560, 180 + i * 105, 560, 1, { background: D.border })] : []),
    ]),
  ]),
];

// --- Footer -----------------------------------------------------------------
const linkCol = (x, title, links, t) => [
  txt(x, 80, 160, 22, title, { fontSize: 14, fontWeight: 700, color: t.text }),
  ...links.map((l, i) => txt(x, 116 + i * 32, 160, 22, l, { fontSize: 14, color: t.muted })),
];
const FOOTER = [
  section('footer-columns', 'Footer · Columns', 'footer', 1200, 360, D.bg, [
    logo(80, 76, 140, 34, 'Northwind', D.text),
    body(80, 120, 300, 60, 'Plan, design and ship better products — together.', D, 15),
    ...linkCol(560, 'Product', ['Features', 'Pricing', 'Changelog', 'Roadmap'], D),
    ...linkCol(760, 'Company', ['About', 'Careers', 'Blog', 'Press'], D),
    ...linkCol(960, 'Resources', ['Docs', 'Guides', 'Support', 'Status'], D),
    box(80, 280, 1040, 1, { background: D.border }),
    txt(80, 302, 400, 22, '© 2026 Northwind Labs. All rights reserved.', { fontSize: 13, color: D.muted }),
    txt(780, 302, 340, 22, 'Privacy · Terms · Cookies', { fontSize: 13, color: D.muted, textAlign: 'right' }),
  ]),
  section('footer-simple', 'Footer · Simple', 'footer', 1200, 120, L.bg, [
    logo(80, 44, 130, 32, 'Northwind', L.text),
    txt(440, 50, 320, 22, 'Product   ·   Pricing   ·   Docs   ·   Contact', { fontSize: 14, color: L.muted, textAlign: 'center' }),
    txt(820, 50, 300, 22, '© 2026 Northwind', { fontSize: 13, color: L.muted, textAlign: 'right' }),
  ], { borderTop: `1px solid ${L.border}` }),
];

// --- CTA ----------------------------------------------------------------------
const CTA = [
  section('cta-banner', 'CTA · Brand banner', 'cta', 1200, 340, L.bg, [
    box(80, 50, 1040, 240, { background: ACC, borderRadius: 28 }),
    heading(140, 104, 620, 60, 'Ready to build something great?', { text: '#ffffff' }, 38),
    txt(140, 170, 600, 50, 'Start free today — no credit card required.', { fontSize: 18, color: 'rgba(255,255,255,0.88)' }),
    btn(860, 138, 200, 56, 'Get started', { background: '#ffffff', color: '#111113' }),
  ]),
  section('cta-dark', 'CTA · Dark centered', 'cta', 1200, 380, D.bg, [
    heading(200, 90, 800, 120, 'Ship your next product in days, not months', D, 44, 'center'),
    body(300, 220, 600, 30, 'Join thousands of teams building faster.', D, 18, 'center'),
    primary(428, 280, 170, 54, 'Start for free'),
    outline(612, 280, 160, 54, 'Talk to sales', D),
  ]),
];

// --- Stats ------------------------------------------------------------------
const STATS = [
  section('stats-row', 'Stats · Row', 'stats', 1200, 300, L.surface, [
    ...[['10k+', 'Teams onboarded'], ['99.99%', 'Uptime SLA'], ['4.9/5', 'Average rating'], ['120+', 'Countries']].flatMap(([v, l], i) => [
      txt(80 + i * 270, 100, 230, 60, v, { fontSize: 46, fontWeight: 800, color: i === 0 ? ACC : L.text, textAlign: 'center', lineHeight: 1.1 }),
      txt(80 + i * 270, 166, 230, 24, l, { fontSize: 15, color: L.muted, textAlign: 'center' }),
    ]),
  ]),
  section('stats-cards-dark', 'Stats · Cards', 'stats', 1200, 320, D.bg, [
    ...[['$2.4M', 'Revenue processed'], ['38%', 'Faster releases'], ['1.2M', 'Monthly users']].flatMap(([v, l], i) => [
      card(80 + i * 355, 70, 330, 180, D),
      txt(110 + i * 355, 110, 270, 56, v, { fontSize: 44, fontWeight: 800, color: D.text, lineHeight: 1.1 }),
      txt(110 + i * 355, 176, 270, 24, l, { fontSize: 15, color: D.muted }),
      box(110 + i * 355, 214, 60, 4, { background: ACC, borderRadius: 4 }),
    ]),
  ]),
];

// --- Logos --------------------------------------------------------------------
const LOGOS = [
  section('logos-row', 'Logo cloud', 'logos', 1200, 200, L.bg, [
    txt(300, 46, 600, 22, 'Trusted by teams at', { fontSize: 14, fontWeight: 600, color: L.muted, textAlign: 'center' }),
    ...['Lumen', 'Fieldnote', 'Atlas', 'Tandem', 'Orbit', 'Kite'].map((n, i) => logo(80 + i * 175, 104, 150, 40, n, '#94a3b8')),
  ]),
];

// --- Contact ----------------------------------------------------------------
const CONTACT = [
  section('contact-split', 'Contact · Split', 'contact', 1200, 560, L.bg, [
    eyebrow(80, 110, 300, 'CONTACT'),
    heading(80, 140, 440, 110, 'Let’s talk about your project', L, 42),
    body(80, 270, 420, 80, 'Tell us a little about what you’re building and we’ll get back within one business day.', L, 17),
    txt(80, 380, 400, 24, 'hello@northwind.com', { fontSize: 16, fontWeight: 600, color: L.text }),
    card(640, 70, 480, 420, L),
    input(670, 100, 420, 60, 'Full name', L),
    input(670, 176, 420, 60, 'Work email', L),
    input(670, 252, 420, 120, 'How can we help?', L),
    primary(670, 400, 420, 56, 'Send message'),
  ]),
];

// --- Components: Buttons ----------------------------------------------------
const BUTTONS = [
  single('btn-primary', 'Primary', 'buttons', btn(0, 0, 180, 52, 'Get started', { background: ACC, color: '#ffffff' })),
  single('btn-secondary', 'Secondary', 'buttons', btn(0, 0, 180, 52, 'Learn more', { background: '#111113', color: '#ffffff' })),
  single('btn-outline', 'Outline', 'buttons', btn(0, 0, 180, 52, 'Contact sales', { color: '#111113', borderWidth: 1, borderStyle: 'solid', borderColor: '#d0d5dd', background: '#ffffff' })),
  single('btn-soft', 'Soft', 'buttons', btn(0, 0, 180, 52, 'View docs', { background: ACC_SOFT, color: ACC })),
  single('btn-pill', 'Pill with arrow', 'buttons', btn(0, 0, 200, 52, 'Start building  →', { background: ACC, color: '#ffffff', borderRadius: 999 })),
  single('btn-gradient', 'Gradient', 'buttons', btn(0, 0, 200, 52, 'Upgrade to Pro', { background: `linear-gradient(135deg, ${ACC}, #ef4444)`, color: '#ffffff', boxShadow: '0 10px 24px rgba(239,68,68,0.25)' })),
  section('btn-group', 'Button group', 'buttons', 360, 52, '#ffffff', [
    txt(0, 15, 120, 22, 'Day', { fontSize: 14, fontWeight: 600, color: '#111113', textAlign: 'center' }),
    box(120, 10, 1, 32, { background: '#e2e8f0' }),
    box(121, 0, 119, 52, { background: ACC_SOFT }),
    txt(121, 15, 119, 22, 'Week', { fontSize: 14, fontWeight: 700, color: ACC, textAlign: 'center' }),
    box(240, 10, 1, 32, { background: '#e2e8f0' }),
    txt(240, 15, 120, 22, 'Month', { fontSize: 14, fontWeight: 600, color: '#111113', textAlign: 'center' }),
  ], { borderRadius: 12, borderWidth: 1, borderStyle: 'solid', borderColor: '#e2e8f0' }),
];

// --- Components: Cards ------------------------------------------------------
const CARDS = [
  section('card-product', 'Product card', 'cards', 300, 380, '#ffffff', [
    box(16, 16, 268, 190, { background: `linear-gradient(135deg, ${ACC_SOFT}, #f1f5f9)`, borderRadius: 14 }),
    txt(20, 222, 260, 24, 'Everyday Backpack', { fontSize: 18, fontWeight: 700, color: L.text }),
    txt(20, 250, 260, 20, 'Water-resistant · 22L', { fontSize: 14, color: L.muted }),
    txt(20, 286, 120, 30, '$89', { fontSize: 24, fontWeight: 800, color: L.text }),
    primary(160, 316, 124, 44, 'Add to cart'),
  ], { borderRadius: 20, borderWidth: 1, borderStyle: 'solid', borderColor: L.border }),
  section('card-profile', 'Profile card', 'cards', 300, 320, '#ffffff', [
    box(110, 32, 80, 80, { background: ACC_SOFT, borderRadius: 999, borderWidth: 2, borderStyle: 'solid', borderColor: ACC }),
    txt(20, 128, 260, 26, 'Alex Morgan', { fontSize: 20, fontWeight: 700, color: L.text, textAlign: 'center' }),
    txt(20, 156, 260, 20, 'Product Designer', { fontSize: 14, color: L.muted, textAlign: 'center' }),
    body(30, 186, 240, 44, 'Designing calm, useful software for busy teams.', L, 14, 'center'),
    primary(30, 252, 112, 42, 'Follow'),
    outline(156, 252, 114, 42, 'Message', L),
  ], { borderRadius: 20, borderWidth: 1, borderStyle: 'solid', borderColor: L.border }),
  section('card-stat', 'Stat card', 'cards', 280, 150, D.surface, [
    txt(24, 24, 200, 20, 'Monthly revenue', { fontSize: 14, color: D.muted }),
    txt(24, 50, 200, 42, '$48,290', { fontSize: 32, fontWeight: 800, color: D.text }),
    box(24, 104, 74, 24, { background: 'rgba(34,197,94,0.15)', borderRadius: 999 }),
    txt(24, 107, 74, 18, '↑ 12.4%', { fontSize: 12, fontWeight: 700, color: '#22c55e', textAlign: 'center' }),
    txt(108, 107, 150, 18, 'vs last month', { fontSize: 12, color: D.muted }),
  ], { borderRadius: 18, borderWidth: 1, borderStyle: 'solid', borderColor: D.border }),
  section('card-blog', 'Blog card', 'cards', 340, 380, '#ffffff', [
    box(0, 0, 340, 180, { background: `linear-gradient(135deg, #1e293b, ${ACC})` }),
    txt(24, 200, 200, 18, 'ENGINEERING · 6 MIN READ', { fontSize: 11, fontWeight: 700, color: ACC, letterSpacing: '0.08em' }),
    txt(24, 226, 292, 60, 'How we cut our build times by 70%', { fontSize: 21, fontWeight: 700, color: L.text, lineHeight: 1.3 }),
    body(24, 290, 292, 44, 'Lessons from moving our monorepo to incremental builds.', L, 14),
    txt(24, 344, 200, 20, 'Read article →', { fontSize: 14, fontWeight: 600, color: L.text }),
  ], { borderRadius: 20, borderWidth: 1, borderStyle: 'solid', borderColor: L.border }),
];

// --- Components: Forms ------------------------------------------------------
const FORMS = [
  section('form-signup', 'Sign up form', 'forms', 420, 520, '#ffffff', [
    txt(40, 40, 340, 36, 'Create your account', { fontSize: 26, fontWeight: 800, color: L.text }),
    txt(40, 80, 340, 22, 'Start your 14-day free trial.', { fontSize: 15, color: L.muted }),
    input(40, 126, 340, 60, 'Full name', L),
    input(40, 200, 340, 60, 'Work email', L),
    input(40, 274, 340, 60, 'Password', L),
    primary(40, 356, 340, 54, 'Create account'),
    txt(40, 426, 340, 22, 'Already have an account? Sign in', { fontSize: 14, color: L.muted, textAlign: 'center' }),
  ], { borderRadius: 24, borderWidth: 1, borderStyle: 'solid', borderColor: L.border, boxShadow: '0 20px 50px rgba(15,23,42,0.08)' }),
  section('form-newsletter', 'Newsletter', 'forms', 760, 220, L.surface, [
    txt(40, 40, 460, 30, 'Get product updates', { fontSize: 24, fontWeight: 800, color: L.text }),
    body(40, 76, 460, 26, 'One short email a month. No spam, ever.', L, 15),
    input(40, 126, 470, 56, 'you@company.com', L),
    primary(524, 126, 196, 56, 'Subscribe'),
  ], { borderRadius: 22, borderWidth: 1, borderStyle: 'solid', borderColor: L.border }),
];

// --- Catalogue ----------------------------------------------------------------
// `kind`: 'sections' are full-width page blocks, 'components' are pieces.
export const TEMPLATE_CATEGORIES = [
  { id: 'buttons', label: 'Buttons', icon: 'buttons', kind: 'components', items: BUTTONS },
  { id: 'cards', label: 'Cards', icon: 'cards', kind: 'components', items: CARDS },
  { id: 'forms', label: 'Forms', icon: 'forms', kind: 'components', items: FORMS },
  { id: 'navigation', label: 'Navigation', icon: 'navigation', kind: 'sections', items: NAV },
  { id: 'hero', label: 'Hero', icon: 'hero', kind: 'sections', items: HERO },
  { id: 'features', label: 'Features', icon: 'features', kind: 'sections', items: FEATURES },
  { id: 'pricing', label: 'Pricing', icon: 'pricing', kind: 'sections', items: PRICING },
  { id: 'testimonials', label: 'Testimonials', icon: 'testimonials', kind: 'sections', items: TESTIMONIALS },
  { id: 'faq', label: 'FAQ', icon: 'faq', kind: 'sections', items: FAQ },
  { id: 'cta', label: 'Call to action', icon: 'cta', kind: 'sections', items: CTA },
  { id: 'stats', label: 'Stats', icon: 'stats', kind: 'sections', items: STATS },
  { id: 'logos', label: 'Logo cloud', icon: 'logos', kind: 'sections', items: LOGOS },
  { id: 'contact', label: 'Contact', icon: 'contact', kind: 'sections', items: CONTACT },
  { id: 'footer', label: 'Footer', icon: 'footer', kind: 'sections', items: FOOTER },
];

// --- Arix page builder ----------------------------------------------------------
// The "text slots" of a template: its text-bearing children, in order. Arix
// writes copy for each slot; buildPage() puts it back in the same order.
const SLOT_TYPES = new Set(['text', 'button', 'logo', 'input']);
const SECTION_TEMPLATES = TEMPLATE_CATEGORIES.filter((c) => c.kind === 'sections').flatMap((c) => c.items.map((t) => ({ ...t, category: c.id })));
const BY_KEY = new Map(SECTION_TEMPLATES.map((t) => [t.key, t]));

// What the server needs to plan a page: each section template's key, category,
// name and the placeholder text of every slot.
export function templateCatalog() {
  return SECTION_TEMPLATES.map((t) => ({
    key: t.key,
    category: t.category,
    name: t.name,
    slots: (t.elements || []).filter((e) => SLOT_TYPES.has(e.type)).map((e) => String(e.content ?? '')),
  }));
}

// Relative luminance (0 dark … 1 light) of a #rrggbb colour.
function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

// An accent has to read on both white and near-black sections; anything too
// dark or too light falls back to the brand colour.
export function usableAccent(hex) {
  if (!/^#[0-9a-f]{6}$/i.test(hex || '')) return null;
  const l = luminance(hex);
  return l > 0.06 && l < 0.6 ? hex : null;
}

// Templates put white text on the accent (buttons, banners) and accent text
// on white and light cards (eyebrows, links), so the accent must reach 4.5:1
// against both.
// Too-light accents are deepened, keeping their hue — the way a designer
// picks the 600/700 shade of a brand colour for buttons.
export function accessibleAccent(hex) {
  if (!/^#[0-9a-f]{6}$/i.test(hex || '')) return hex;
  const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  for (let t = 0; t <= 0.9; t += 0.04) {
    const c = rgb.map((v) => Math.round(v * (1 - t)));
    const out = `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
    if (1.05 / (luminance(out) + 0.05) >= 4.75) return out; // 4.5:1 on white and on the #f8fafc cards
  }
  return hex;
}

const recolour = (value, accent) =>
  typeof value === 'string' ? value.replace(/var\(--c-main(?:,\s*#[0-9a-f]{3,8})?\)/gi, accent) : value;

// --- design direction → tokens ---------------------------------------------
// Arix's direction ({ fonts, radius, motion }) applied to every element of a
// built page, so the whole page shares one type pairing, one corner style
// and one motion language.
const KNOWN_FONTS = new Set(FONTS.map((f) => f.family));

// Headings, logos and large text take the heading font; the rest the body font.
function withFonts(el, fonts) {
  if (!fonts || !SLOT_TYPES.has(el.type)) return el.css;
  const size = Number(el.css?.fontSize) || 16;
  const role = el.type === 'logo' || size >= 22 ? 'heading' : 'body';
  const family = fonts[role];
  return KNOWN_FONTS.has(family) ? { ...el.css, fontFamily: fontStack(family) } : el.css;
}

// sharp: crisp corners · soft: as designed · round: friendlier, pill buttons.
function withRadius(css, radius) {
  const r = Number(css?.borderRadius);
  if (!r || radius === 'soft' || !radius) return css;
  if (radius === 'sharp') return { ...css, borderRadius: r >= 999 ? 8 : Math.max(2, Math.round(r * 0.35)) };
  return { ...css, borderRadius: r >= 999 ? 999 : Math.min(40, Math.round(r * 1.6)) };
}

// Entrance motion per section, staggered top to bottom; "lively" also pops
// the primary buttons in. Played on the canvas with GSAP (NodeView), which
// skips it when the viewer prefers reduced motion.
function sectionMotion(motion, index) {
  if (motion === 'subtle') return { preset: 'fadeIn', trigger: 'load', duration: 0.5, delay: Math.min(index * 0.06, 0.4) };
  if (motion === 'lively') return { preset: 'slideUp', trigger: 'load', duration: 0.7, delay: Math.min(index * 0.08, 0.6) };
  return null;
}

// Turn Arix's plan ({ sections: [{ template, texts }], accent, direction })
// into insertable section items, stacked top to bottom in a 1200px column.
// Returns [{ item, x, y }] relative to the page's top-left.
export function buildPage(plan) {
  const accent = usableAccent(plan?.accent);
  const { fonts, radius, motion } = plan?.direction || {};
  const out = [];
  let y = 0;
  for (const s of plan?.sections || []) {
    const tpl = BY_KEY.get(s.template);
    if (!tpl) continue;
    let slot = 0;
    const tint = (css) => (accent ? Object.fromEntries(Object.entries(css || {}).map(([k, v]) => [k, recolour(v, accent)])) : css);
    const elements = (tpl.elements || []).map((e) => {
      const copy = { ...e, css: tint(e.css) };
      if (SLOT_TYPES.has(e.type)) {
        const text = s.texts?.[slot];
        slot += 1;
        if (typeof text === 'string' && text.trim()) copy.content = text;
      }
      copy.css = withRadius(withFonts(copy, fonts), radius);
      if (motion === 'lively' && copy.type === 'button' && accent && copy.css?.background === accent) {
        copy.animation = { preset: 'scaleIn', trigger: 'load', duration: 0.5, delay: Math.min(out.length * 0.08, 0.6) + 0.25 };
      }
      return copy;
    });
    const { category, ...item } = tpl;
    const anim = sectionMotion(motion, out.length);
    out.push({ item: { ...item, css: withRadius(tint(item.css), radius), elements, ...(anim ? { animation: anim } : {}) }, x: Math.round((1200 - tpl.width) / 2), y });
    y += tpl.height;
  }
  return out;
}
