// app/gallery/_data.js — the Gallery's starter content.
//
// These are SAMPLE projects made by the AakaarIO team to show what the
// builder can create; every one is marked `sample: true` and shown as
// "Sample". No likes, views or "trending" numbers are invented — the
// Gallery sorts by curation (featured) and date only.
//
// `preview` reuses the template thumbnails (app/templates/_components/Thumb).
// `prompt` is the natural-language request behind AI creations.

export const TYPES = ['All', 'Websites', 'SaaS', 'Dashboards', 'AI Apps', 'E-commerce', 'Mobile UI', 'Portfolios', 'Admin Panels'];
export const INDUSTRIES = ['E-commerce', 'Education', 'Healthcare', 'Finance', 'Real Estate', 'Productivity', 'AI Tools', 'Hospitality', 'Community'];
export const STYLES = ['Minimal', 'Dark', 'Bold', 'Soft', 'Corporate'];

const S = 'AakaarIO team';

export const PROJECTS = [
  {
    id: 'analytics-platform', name: 'Analytics Platform', type: 'Dashboards', industry: 'Productivity', style: 'Dark', featured: true, added: '2026-10-08',
    tagline: 'Dashboard · SaaS', preview: 'dashboard', tone: 'dark', creator: S, sample: true,
    desc: 'A revenue and product analytics workspace with team dashboards, cohort charts and scheduled reports.',
    stack: ['Next.js', 'PostgreSQL', 'Charts', 'Auth'], features: ['Custom dashboards per team', 'Revenue, retention and cohort charts', 'Scheduled PDF reports', 'Role-based sharing'],
    prompt: 'A product analytics platform with team dashboards, revenue and retention charts, cohort analysis, scheduled email reports and role-based sharing.',
  },
  {
    id: 'commerce-studio', name: 'Commerce Studio', type: 'E-commerce', industry: 'E-commerce', style: 'Minimal', featured: true, added: '2026-10-06',
    tagline: 'Storefront · E-commerce', preview: 'store', tone: 'light', creator: S, sample: true,
    desc: 'A clean storefront with product drops, a fast checkout and an admin for stock and orders.',
    stack: ['Next.js', 'Stripe', 'PostgreSQL'], features: ['Product drops with countdowns', 'One-page checkout', 'Stock and order admin', 'Discount codes'],
    prompt: 'A minimal e-commerce storefront with product drops and countdowns, a one-page checkout with card payments, discount codes, and an admin for stock and orders.',
  },
  {
    id: 'ai-saas', name: 'Copilot for Support', type: 'AI Apps', industry: 'AI Tools', style: 'Dark', featured: true, added: '2026-10-10',
    tagline: 'AI App · SaaS', preview: 'chat', tone: 'dark', creator: S, sample: true, ai: true,
    desc: 'An AI support assistant that answers from your help centre and hands off to a human when unsure.',
    stack: ['Next.js', 'OpenAI', 'Vector DB', 'Auth'], features: ['Answers cite help-centre articles', 'Human hand-off when confidence is low', 'Conversation analytics', 'Widget for any website'],
    prompt: 'An AI customer-support assistant that answers questions from our help-centre articles with citations, hands the chat to a human agent when it is unsure, and shows analytics on resolved conversations.',
  },
  {
    id: 'pipeline-crm', name: 'Pipeline CRM', type: 'SaaS', industry: 'Productivity', style: 'Corporate', featured: true, added: '2026-10-02',
    tagline: 'CRM · SaaS', preview: 'crm', tone: 'light', creator: S, sample: true,
    desc: 'A kanban sales pipeline with contacts, follow-up tasks and win-rate reports.',
    stack: ['Next.js', 'PostgreSQL', 'Auth'], features: ['Drag-and-drop pipeline', 'Contacts with activity history', 'Follow-up reminders', 'Win-rate by owner'],
    prompt: 'A CRM with a drag-and-drop deal pipeline, contacts with activity history, follow-up reminders and win-rate reports by sales owner.',
  },
  {
    id: 'launch-landing', name: 'Launch Landing Page', type: 'Websites', industry: 'Productivity', style: 'Bold', featured: false, added: '2026-09-28',
    tagline: 'Landing page · Website', preview: 'portfolio', tone: 'light', creator: S, sample: true, ai: true,
    desc: 'A bold product launch page with a waitlist, feature highlights and pricing.',
    stack: ['Next.js', 'Tailwind CSS'], features: ['Waitlist sign-up', 'Feature highlights', 'Pricing table', 'FAQ'],
    prompt: 'A bold launch landing page for a productivity app with a waitlist form, three feature highlights, a pricing table with two plans and an FAQ.',
  },
  {
    id: 'course-hub', name: 'Course Hub', type: 'SaaS', industry: 'Education', style: 'Soft', featured: false, added: '2026-09-25',
    tagline: 'Learning · Education', preview: 'lms', tone: 'light', creator: S, sample: true,
    desc: 'Courses, lessons and quizzes with progress tracking for students and instructors.',
    stack: ['Next.js', 'PostgreSQL', 'Auth'], features: ['Video lessons', 'Auto-graded quizzes', 'Progress and certificates', 'Instructor dashboard'],
    prompt: 'A course platform with video lessons, auto-graded quizzes, progress tracking with certificates and an instructor dashboard.',
  },
  {
    id: 'clinic-booking', name: 'Clinic Booking', type: 'Websites', industry: 'Healthcare', style: 'Soft', featured: false, added: '2026-09-20',
    tagline: 'Booking · Healthcare', preview: 'health', tone: 'light', creator: S, sample: true, ai: true,
    desc: 'Patients pick a doctor and a free slot; the clinic manages schedules.',
    stack: ['Next.js', 'PostgreSQL', 'Email'], features: ['Doctor profiles', 'Live slot availability', 'Email reminders', 'Clinic schedule admin'],
    prompt: 'A clinic website where patients choose a doctor by specialty, book an available slot, get email reminders, and the clinic manages schedules.',
  },
  {
    id: 'homes-finder', name: 'Homes Finder', type: 'Websites', industry: 'Real Estate', style: 'Bold', featured: false, added: '2026-09-18',
    tagline: 'Listings · Real estate', preview: 'realestate', tone: 'dark', creator: S, sample: true,
    desc: 'Property search with map filters, galleries and agent contact.',
    stack: ['Next.js', 'PostgreSQL', 'Maps'], features: ['Map and filter search', 'Photo galleries', 'Saved homes', 'Agent contact forms'],
    prompt: 'A real estate site with map-based property search, filters for price and rooms, photo galleries, saved homes and agent contact forms.',
  },
  {
    id: 'budget-mobile', name: 'Pocket Budget', type: 'Mobile UI', industry: 'Finance', style: 'Dark', featured: false, added: '2026-10-04',
    tagline: 'Mobile UI · Finance', preview: 'finance', tone: 'dark', creator: S, sample: true, ai: true, mobileFirst: true,
    desc: 'A mobile-first budgeting app with categories, goals and monthly trends.',
    stack: ['React', 'PostgreSQL', 'Charts'], features: ['Quick-add expenses', 'Budgets per category', 'Savings goals', 'Monthly trend charts'],
    prompt: 'A mobile-first personal budgeting app with quick-add expenses, budgets per category, savings goals and monthly spending trends.',
  },
  {
    id: 'ops-admin', name: 'Ops Admin Console', type: 'Admin Panels', industry: 'Productivity', style: 'Corporate', featured: false, added: '2026-09-15',
    tagline: 'Admin panel · Internal tool', preview: 'admin', tone: 'light', creator: S, sample: true,
    desc: 'An internal console with data tables, approvals and an audit log.',
    stack: ['Next.js', 'PostgreSQL', 'Auth'], features: ['Sortable, filterable tables', 'Approval queues', 'Role-based access', 'Audit log'],
    prompt: 'An internal operations console with sortable data tables, approval queues, role-based access and a full audit log.',
  },
  {
    id: 'studio-portfolio', name: 'Studio Portfolio', type: 'Portfolios', industry: 'Productivity', style: 'Minimal', featured: false, added: '2026-09-10',
    tagline: 'Portfolio · Website', preview: 'portfolio', tone: 'light', creator: S, sample: true,
    desc: 'A designer portfolio with case studies and a contact form.',
    stack: ['Next.js', 'Tailwind CSS'], features: ['Case study pages', 'Filterable work grid', 'About and timeline', 'Contact form'],
    prompt: 'A minimal designer portfolio with a filterable work grid, case study pages, an about section with a timeline and a contact form.',
  },
  {
    id: 'bistro', name: 'Bistro Orders', type: 'E-commerce', industry: 'Hospitality', style: 'Bold', featured: false, added: '2026-09-05',
    tagline: 'Ordering · Restaurant', preview: 'restaurant', tone: 'dark', creator: S, sample: true,
    desc: 'Menu, pickup ordering and table reservations for a restaurant.',
    stack: ['Next.js', 'Stripe', 'PostgreSQL'], features: ['Menu by category', 'Pickup orders', 'Reservations', 'Kitchen screen'],
    prompt: 'A restaurant site with a menu by category, pickup ordering with card payments, table reservations and a kitchen screen for incoming orders.',
  },
  {
    id: 'writer-ai', name: 'Brand Writer', type: 'AI Apps', industry: 'AI Tools', style: 'Minimal', featured: false, added: '2026-10-09',
    tagline: 'AI App · Content', preview: 'ai', tone: 'dark', creator: S, sample: true, ai: true,
    desc: 'Generate on-brand marketing copy with templates and a brand-voice profile.',
    stack: ['Next.js', 'OpenAI', 'PostgreSQL'], features: ['Copy templates', 'Brand-voice profile', 'AI rewrite in the editor', 'Document library'],
    prompt: 'An AI writing tool that generates marketing copy from templates using our brand-voice profile, with AI rewrite inside a rich-text editor and a document library.',
  },
  {
    id: 'forum', name: 'Maker Forum', type: 'Websites', industry: 'Community', style: 'Soft', featured: false, added: '2026-09-01',
    tagline: 'Community · Forum', preview: 'community', tone: 'light', creator: S, sample: true,
    desc: 'A community forum with topics, votes and moderation tools.',
    stack: ['Next.js', 'PostgreSQL', 'Auth'], features: ['Topics and replies', 'Votes and accepted answers', 'Member reputation', 'Moderation queue'],
    prompt: 'A maker community forum with topics and threaded replies, votes and accepted answers, member reputation and a moderation queue.',
  },
];
