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
    prompt: 'A landing page for a shared inbox used by support teams. Open with a headline that says who it is for, one sentence on the problem it solves, and a single Start free trial action. Then three equal feature cards, a row of four customer names, and three pricing tiers where the middle tier is marked Most chosen. Close by repeating the same trial action. One column on a phone, three cards on a desktop. Same padding and gap in every band. Real product copy, not a generic startup slogan.',
  },
  {
    id: 'ecommerce',
    name: 'E-Commerce',
    desc: 'Sell products online',
    prompt: 'An online shop for a small ceramics studio selling handmade cups, plates, and bowls. Header with the studio name, a search field, and a cart count. A short hero about the clay and who the pieces are for, then wrapping category chips, then eight products. Each product card is identical: a photo frame, the piece name, the price, and one Add to bag action. One column on a phone, two on a tablet, four on a desktop, with the same gap and card height. Footer with shipping, returns, and a visit note. Prices and names must be ceramics, not generic products.',
  },
  {
    id: 'portfolio',
    name: 'Portfolio',
    desc: 'Show your work',
    prompt: 'A portfolio for an independent interface designer. Left-aligned name at a large display size, one line naming the kind of work they take, and two actions: View work and Contact. Then three selected projects in a row. Each project card matches: a media frame, the project name, one sentence on the outcome, and a row of skill captions. Below that, one wrapping row of skills and a contact form with name, email, and message. One column on a phone, three projects on a desktop. Use the designer’s real name and three different projects, not placeholders.',
  },
  {
    id: 'blog',
    name: 'Blog',
    desc: 'Write and share articles',
    prompt: 'A magazine homepage for a city food writer. One featured essay with a title and a two-line standfirst, then six article cards. Each card has a category caption, a title, and a reading time, and every card is the same height. On a desktop, a short list of topics sits beside the grid; on a phone that list stacks above it. End with a three-line author note and an email sign-up. No "Welcome to my blog" and no identical placeholder titles.',
  },
  {
    id: 'agency',
    name: 'Agency',
    desc: 'Services and team',
    prompt: 'A site for a three-person brand studio that works with local food and drink companies. Headline states that, with one Start a project action. Then three services in equal cards, two case studies that name the client and the result, a row of four client names, and a contact form. The same action style appears in the header and in a closing band. One column on a phone. No video background and no stock "we are a full-service agency" line.',
  },
  {
    id: 'restaurant',
    name: 'Restaurant',
    desc: 'Menu and table bookings',
    prompt: 'A site for a neighbourhood wood-fired restaurant. Headline names the cuisine and the neighbourhood, one sentence on the room, and a Book a reservation action. The menu is three groups — small plates, mains, dessert — with each dish name and price on the same line and the same row height. Then a short note from the kitchen, three guest quotes, and a reservation form for date, time, party size, and name. The menu stacks on a phone. Dishes should sound like this kitchen, not Item 1.',
  },
  {
    id: 'travel',
    name: 'Travel',
    desc: 'Trips and destinations',
    prompt: 'A booking site for a company that runs week-long walking trips. Start with a search for month and region. Then six destinations, each card the same: place name, trip length, and price. One column on a phone, three on a desktop. Below that, three sample itineraries with a day-by-day line, and a booking form for dates, number of travellers, and email. Use real-sounding places and prices, not Destination 1.',
  },
  {
    id: 'health',
    name: 'Health & Wellness',
    desc: 'Services and appointments',
    prompt: 'A site for a physiotherapy clinic. Headline says who they treat, with one Book a visit action. Then four services in equal cards: sport injuries, back pain, post-surgery, and workplace desks. Then three practitioners, each with a name and the one thing they focus on. Then a booking form for service, preferred day, and time. One column on a phone, four service cards on a desktop. Specific and calm, not a generic spa.',
  },
];

export const IDEAS = [
  { short: 'Designer portfolio, three projects', text: 'A portfolio for a freelance brand designer. Large name, one-line role, three equal project cards with the outcome of each project, a skills row, and a contact form. One column on a phone, three cards on a desktop.' },
  { short: 'Bakery shop with prices', text: 'An online shop for a neighbourhood bakery. Header with cart count, a short hero about sourdough, category chips, and eight products each showing name, price, and Add to bag. Same card size throughout. Four columns only on a desktop.' },
  { short: 'Support inbox, three prices', text: 'A landing page for a support-team inbox. One headline, one sentence, a Start trial action, three feature cards, four customer names, and three pricing tiers with the middle one marked Most chosen. Repeat the same trial action at the end.' },
  { short: 'Food writer, featured essay', text: 'A magazine homepage for a food writer. One featured essay, six article cards with category and reading time, a topic list beside them on desktop, and an email sign-up. No welcome-to-my-blog line.' },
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
