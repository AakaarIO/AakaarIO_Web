// Content for the prompt-entry page.
//
// Labels are written for non-technical users. The `id` values are what the
// API expects (mode, backend niche, template) — change labels freely, but
// keep the ids in sync with the API.

export const MODES = [
  {
    id: 'frontend',
    label: 'Website',
    desc: 'The pages people see. You can edit every part visually afterwards.',
    cta: 'Create my website',
  },
  {
    id: 'backend',
    label: 'App backend',
    desc: 'The behind-the-scenes part: saving data, user accounts, orders.',
    cta: 'Create my backend',
  },
  {
    id: 'fullstack',
    label: 'Complete app',
    desc: 'A website and its backend, built together and already connected.',
    cta: 'Create my app',
  },
];

// `id` is sent to the API as `niche` / `backend_niche`; `tech` is the
// original developer-facing description, shown under "Technical details".
export const NICHES = [
  {
    id: 'REST CRUD API',
    label: 'Simple database',
    desc: 'Save, edit and list any kind of item',
    handles: ['Add, edit and delete items', 'Keep everything in a database'],
    tech: 'Express CRUD with Prisma ORM',
  },
  {
    id: 'Auth System',
    label: 'User accounts',
    desc: 'Let people sign up and log in',
    handles: ['Sign-up and log-in', 'Keep people signed in'],
    tech: 'JWT auth with register/login',
  },
  {
    id: 'Task Manager API',
    label: 'Tasks & teams',
    desc: 'Projects, tasks and team members',
    handles: ['Projects', 'Tasks', 'Team members'],
    tech: 'Projects, tasks, team members',
  },
  {
    id: 'E-commerce Backend',
    label: 'Online store',
    desc: 'Products, orders and a shopping cart',
    handles: ['Products', 'Orders', 'Shopping cart'],
    tech: 'Products, orders, cart',
  },
  {
    id: 'Blog / CMS API',
    label: 'Blog or articles',
    desc: 'Posts, tags and authors',
    handles: ['Posts', 'Tags', 'Authors'],
    tech: 'Posts, tags, authors',
  },
];

export const TEMPLATES = [
  {
    id: 'saas',
    name: 'SaaS Landing',
    desc: 'Show off a software product',
    prompt: 'A modern SaaS landing page with a bold hero section featuring a gradient background, feature grid with icons, pricing table with 3 tiers, testimonial carousel, and a call-to-action footer',
  },
  {
    id: 'ecommerce',
    name: 'E-Commerce',
    desc: 'Sell products online',
    prompt: 'An e-commerce product page with a hero banner, product grid with hover effects, category filters, featured products section, customer reviews, and newsletter signup',
  },
  {
    id: 'portfolio',
    name: 'Portfolio',
    desc: 'Show your work',
    prompt: 'A creative portfolio website with an animated hero section, project gallery with masonry layout, skills showcase, about me section with timeline, and contact form',
  },
  {
    id: 'blog',
    name: 'Blog',
    desc: 'Write and share articles',
    prompt: 'A minimalist blog homepage with a featured post hero, article cards in a grid layout, category sidebar, author bio section, and newsletter subscription',
  },
  {
    id: 'agency',
    name: 'Agency',
    desc: 'Services and team',
    prompt: 'A professional agency website with a video hero background, services grid with icons, team member cards, client logos carousel, case studies section, and contact form',
  },
  {
    id: 'restaurant',
    name: 'Restaurant',
    desc: 'Menu and table bookings',
    prompt: 'An elegant restaurant website with a fullscreen hero image, menu sections with categories, photo gallery, chef spotlight, customer reviews, and online reservation form',
  },
  {
    id: 'travel',
    name: 'Travel',
    desc: 'Trips and destinations',
    prompt: 'A travel booking website with a search hero section, popular destinations grid, travel packages with pricing, customer testimonials, travel tips blog, and booking form',
  },
  {
    id: 'health',
    name: 'Health & Wellness',
    desc: 'Services and appointments',
    prompt: 'A health and wellness website with a calming hero section, services grid, practitioner profiles, client testimonials, wellness blog, and appointment scheduling',
  },
];

export const IDEAS = [
  { short: 'Portfolio with a project gallery', text: 'A modern portfolio website with a hero section and project gallery' },
  { short: 'Shop page with reviews', text: 'An e-commerce landing page with product cards and testimonials' },
  { short: 'Dashboard with charts', text: 'A SaaS dashboard with charts and data tables' },
  { short: 'Simple blog', text: 'A minimalist blog layout with card-based articles' },
];

// Plain-language section names, matched against what the user typed so the
// "What we'll build" panel fills in as they write.
export const SECTION_RULES = [
  ['Top banner', /hero|banner/],
  ['Features', /feature|services grid|skills/],
  ['Pricing', /pricing|tier|packages/],
  ['Reviews', /testimonial|review/],
  ['Photo gallery', /gallery|masonry|portfolio|destinations|photo/],
  ['Product list', /product|shop|store/],
  ['Articles', /blog|article|post/],
  ['Team', /team|practitioner|chef|author bio|about me/],
  ['Charts & tables', /dashboard|chart|table|data/],
  ['Contact / booking form', /contact|form|booking|reservation|scheduling|appointment/],
  ['Newsletter sign-up', /newsletter|subscription|subscribe/],
  ['Menu', /\bmenu\b/],
  ['Call to action', /footer|call-to-action|\bcta\b/],
];

export function detectSections(text) {
  const t = text.toLowerCase();
  return SECTION_RULES.filter(([, re]) => re.test(t)).map(([name]) => name);
}

export const WRITING_TIPS = [
  'Say who it’s for — “for a local bakery”',
  'List the parts you want — “a menu, photos and a contact form”',
  'Mention a feel — “calm and minimal” or “bold and colourful”',
];

export const BUILD_STEPS = [
  'Reading your description',
  'Planning the layout',
  'Building it',
  'Opening the editor',
];

// Lines the hero sentence cycles through. The first one is also what
// screen readers hear.
export const LEDES = [
  'Describe your idea in everyday words. We’ll turn it into a real project you can change however you like — no coding needed.',
  'Tell us what you need — a shop, a portfolio, a booking page — and we’ll build the first version for you.',
  'No design skills and no code. Say what you want, then change any word, colour or section afterwards.',
  'A website, the backend behind it, or both — it all starts with a sentence.',
];
