// app/templates/_data.js — the app template catalogue.
//
// Each template is a starting description the builder turns into an app
// ("Use Template" hands `prompt` to /prompt-entry), plus what it includes.
// `preview` picks the illustrative thumbnail (templates/_components/Thumb.jsx).
// Badges are editorial ("Featured", "New", "Starter") — there's no usage
// data behind them, so there are no download counts or "popular" claims.

export const CATEGORY_HINT = {
  SaaS: 'Products people subscribe to', 'AI Tools': 'Chat, writing and AI workflows', 'E-commerce': 'Stores and ordering', Marketplace: 'Two-sided platforms',
  Dashboard: 'Internal tools and admin', CRM: 'Customers, leads and deals', Portfolio: 'Personal sites', Education: 'Courses and learning',
  Healthcare: 'Appointments and clinics', Finance: 'Money and budgets', Community: 'Forums and members', Boilerplates: 'Clean starting points',
};

export const CATEGORIES = ['All', 'SaaS', 'AI Tools', 'E-commerce', 'Marketplace', 'Dashboard', 'CRM', 'Portfolio', 'Education', 'Healthcare', 'Finance', 'Community', 'Boilerplates'];

export const TEMPLATES = [
  {
    id: 'ai-crm', name: 'AI CRM', category: 'CRM', badge: 'Featured', added: 16, preview: 'crm', tone: 'light',
    desc: 'Customer management with AI insights and automated workflows.', stack: ['Next.js', 'OpenAI', 'PostgreSQL', 'Auth', 'Tailwind'],
    pages: ['Pipeline', 'Contacts', 'Deals', 'Insights', 'Automations', 'Settings'],
    features: ['Contacts, companies and a deal pipeline', 'AI summaries and next-step suggestions per deal', 'Automated follow-up workflows', 'Team roles and activity history'],
    prompt: 'An AI-powered CRM with contacts, companies and a kanban deal pipeline, AI-generated deal summaries and suggested next steps, automated follow-up workflows triggered by deal stage changes, team members with roles, and an activity history per contact.',
  },
  {
    id: 'project-management', name: 'Project Management', category: 'SaaS', badge: 'New', added: 17, preview: 'admin', tone: 'light',
    desc: 'Collaborate, track progress and deliver faster with a modern workspace.', stack: ['Next.js', 'Supabase', 'Tailwind', 'Auth'],
    pages: ['Projects', 'Board', 'List', 'Timeline', 'Team', 'Settings'],
    features: ['Projects with boards, lists and timelines', 'Tasks with assignees, due dates and labels', 'Comments and mentions', 'Workspace members and roles'],
    prompt: 'A project management workspace with projects shown as kanban boards, lists and a timeline, tasks with assignees, due dates, priorities and labels, comments with @mentions, notifications, and workspace members with roles.',
  },
  {
    id: 'saas-dashboard', name: 'SaaS Dashboard', category: 'SaaS', badge: 'Featured', added: 12, preview: 'dashboard', tone: 'dark',
    desc: 'Modern dashboard with auth, teams, billing and analytics.', stack: ['Next.js', 'Supabase', 'Tailwind', 'Stripe', 'Charts'],
    pages: ['Overview', 'Analytics', 'Customers', 'Billing', 'Team', 'Settings'],
    features: ['Sign in, sign up and password reset', 'Team workspaces with roles', 'Subscription plans and invoices', 'Charts for revenue, usage and growth'],
    prompt: 'A SaaS analytics dashboard with sign-in, team workspaces with owner/admin/member roles, an overview page with revenue and active-user stat cards and charts, a customers table with search and filters, subscription billing with plans and invoices, and account settings.',
  },
  {
    id: 'ecommerce-store', name: 'E-commerce Store', category: 'E-commerce', badge: 'Featured', added: 11, preview: 'store', tone: 'light',
    desc: 'Full-stack store with payments, product management and CMS.', stack: ['Next.js', 'Stripe', 'PostgreSQL', 'Tailwind'],
    pages: ['Home', 'Catalogue', 'Product', 'Cart', 'Checkout', 'Orders', 'Admin'],
    features: ['Product catalogue with categories and search', 'Cart and checkout with card payments', 'Order history for customers', 'Admin for products, stock and orders'],
    prompt: 'An e-commerce store with a home page, product catalogue with categories, filters and search, product detail pages with images and reviews, a cart and checkout with card payments, customer order history, and an admin area to manage products, stock levels and orders.',
  },
  {
    id: 'crm-platform', name: 'CRM Platform', category: 'CRM', badge: 'New', added: 14, preview: 'crm', tone: 'light',
    desc: 'Manage leads, clients, deals and team collaboration.', stack: ['Next.js', 'PostgreSQL', 'Auth'],
    pages: ['Pipeline', 'Contacts', 'Companies', 'Deals', 'Tasks', 'Reports'],
    features: ['Kanban deal pipeline with stages', 'Contacts and companies with notes', 'Tasks and reminders per deal', 'Sales reports by owner and stage'],
    prompt: 'A CRM for a small sales team: contacts and companies with notes and activity history, a kanban deal pipeline with custom stages and deal values, tasks and reminders, team members with roles, and reports on won deals by owner and stage.',
  },
  {
    id: 'ai-chat', name: 'AI Chat Application', category: 'AI Tools', badge: 'New', added: 13, preview: 'chat', tone: 'dark',
    desc: 'Full-stack chat app with AI, memory and user management.', stack: ['Next.js', 'OpenAI', 'Auth.js', 'Vector DB', 'PostgreSQL'],
    pages: ['Chat', 'Conversations', 'Knowledge base', 'Usage', 'Settings'],
    features: ['Streaming chat with conversation history', 'Upload documents as a knowledge base', 'Answers cite the source documents', 'Usage and cost per user'],
    prompt: 'An AI chat application with sign-in, a streaming chat interface with conversation history, a knowledge base where users upload documents that the assistant answers from with citations, usage limits per user, and an admin page showing usage and costs.',
  },
  {
    id: 'portfolio', name: 'Portfolio Website', category: 'Portfolio', badge: 'Starter', added: 6, preview: 'portfolio', tone: 'light',
    desc: 'Modern portfolio for developers, designers and creators.', stack: ['Next.js', 'Tailwind CSS'],
    pages: ['Home', 'Projects', 'Project detail', 'About', 'Contact'],
    features: ['Hero with intro and call to action', 'Project gallery with case studies', 'Skills and experience timeline', 'Contact form'],
    prompt: 'A modern personal portfolio for a product designer with a hero introduction and photo, a filterable project gallery with case study pages, a skills section, an experience timeline, testimonials, and a contact form.',
  },
  {
    id: 'lms', name: 'Learning Management System', category: 'Education', badge: 'Featured', added: 10, preview: 'lms', tone: 'light',
    desc: 'Complete LMS with courses, quizzes and progress tracking.', stack: ['Next.js', 'PostgreSQL', 'Auth'],
    pages: ['Catalogue', 'Course', 'Lesson', 'Quiz', 'My learning', 'Instructor'],
    features: ['Courses with modules and video lessons', 'Quizzes with automatic grading', 'Progress tracking and certificates', 'Instructor dashboard'],
    prompt: 'A learning management system with a course catalogue, courses made of modules and lessons with video and text, quizzes with automatic grading, student progress tracking and completion certificates, and an instructor dashboard to create courses and see enrolments.',
  },
  {
    id: 'real-estate', name: 'Real Estate Platform', category: 'Marketplace', badge: null, added: 9, preview: 'realestate', tone: 'dark',
    desc: 'Property listings, search and agent management.', stack: ['Next.js', 'PostgreSQL', 'Maps'],
    pages: ['Home', 'Search', 'Listing', 'Agents', 'Saved', 'Agent portal'],
    features: ['Search with price, rooms and location filters', 'Listing pages with photo galleries', 'Saved homes and viewing requests', 'Agent portal to manage listings'],
    prompt: 'A real estate platform with a hero search, property listings with filters for price, bedrooms and location on a map, listing detail pages with photo galleries, saved homes, viewing requests, and an agent portal to publish and manage listings.',
  },
  {
    id: 'healthcare', name: 'Healthcare Appointment', category: 'Healthcare', badge: null, added: 8, preview: 'health', tone: 'light',
    desc: 'Book appointments, manage doctors and patient records.', stack: ['Next.js', 'PostgreSQL', 'Auth'],
    pages: ['Home', 'Doctors', 'Book', 'My appointments', 'Records', 'Clinic admin'],
    features: ['Doctor profiles with specialties', 'Online booking with available slots', 'Patient appointment history', 'Clinic admin for schedules'],
    prompt: 'A healthcare appointment app where patients browse doctors by specialty, book available time slots, see and cancel their appointments, and keep basic visit notes, with a clinic admin area to manage doctors, schedules and bookings.',
  },
  {
    id: 'marketplace', name: 'Freelance Marketplace', category: 'Marketplace', badge: 'New', added: 15, preview: 'marketplace', tone: 'light',
    desc: 'Two-sided marketplace for services with reviews and payouts.', stack: ['Next.js', 'Stripe', 'PostgreSQL'],
    pages: ['Browse', 'Service', 'Seller profile', 'Orders', 'Messages', 'Seller dashboard'],
    features: ['Sellers list services with packages', 'Buyers order and pay in-app', 'Messaging between buyer and seller', 'Ratings, reviews and seller payouts'],
    prompt: 'A two-sided freelance marketplace where sellers publish services with pricing packages, buyers browse by category, order and pay, both sides message each other per order, buyers leave ratings and reviews, and sellers see earnings and payouts.',
  },
  {
    id: 'finance', name: 'Personal Finance Tracker', category: 'Finance', badge: null, added: 7, preview: 'finance', tone: 'dark',
    desc: 'Track spending, budgets and savings goals.', stack: ['Next.js', 'PostgreSQL', 'Charts'],
    pages: ['Overview', 'Transactions', 'Budgets', 'Goals', 'Reports'],
    features: ['Accounts and transactions with categories', 'Monthly budgets with alerts', 'Savings goals with progress', 'Spending reports and trends'],
    prompt: 'A personal finance tracker with accounts and categorised transactions, monthly budgets per category with over-budget warnings, savings goals with progress, and reports showing spending trends by month and category.',
  },
  {
    id: 'admin-dashboard', name: 'Admin Dashboard', category: 'Dashboard', badge: 'Starter', added: 5, preview: 'admin', tone: 'light',
    desc: 'Internal admin panel with tables, filters and roles.', stack: ['Next.js', 'PostgreSQL', 'Auth'],
    pages: ['Dashboard', 'Users', 'Records', 'Audit log', 'Settings'],
    features: ['Data tables with sort, filter and export', 'Create / edit forms with validation', 'Role-based access', 'Audit log of changes'],
    prompt: 'An internal admin dashboard with sign-in, role-based access for admins and staff, a dashboard of key numbers, data tables with sorting, filters and CSV export, create and edit forms with validation, and an audit log of every change.',
  },
  {
    id: 'community', name: 'Community Forum', category: 'Community', badge: null, added: 4, preview: 'community', tone: 'light',
    desc: 'Discussion forum with topics, replies and moderation.', stack: ['Next.js', 'PostgreSQL', 'Auth'],
    pages: ['Feed', 'Topic', 'Categories', 'Profile', 'Moderation'],
    features: ['Topics and threaded replies', 'Upvotes and best answers', 'User profiles and reputation', 'Moderation queue and reports'],
    prompt: 'A community discussion forum with categories, topics and threaded replies, upvotes and accepted answers, user profiles with reputation, notifications, and a moderation queue for reported posts.',
  },
  {
    id: 'ai-writer', name: 'AI Content Writer', category: 'AI Tools', badge: null, added: 3, preview: 'ai', tone: 'dark',
    desc: 'Generate, edit and organise marketing copy with AI.', stack: ['Next.js', 'OpenAI', 'PostgreSQL'],
    pages: ['Editor', 'Templates', 'Documents', 'Brand voice', 'Usage'],
    features: ['Prompt templates for blogs, ads and emails', 'Rich-text editor with AI rewrite', 'Brand voice settings', 'Document library'],
    prompt: 'An AI content writing app with sign-in, prompt templates for blog posts, ads and emails, a rich-text editor with AI rewrite and expand actions, a brand-voice profile used in every generation, and a document library.',
  },
  {
    id: 'saas-starter', name: 'SaaS Starter Kit', category: 'Boilerplates', badge: 'Starter', added: 2, preview: 'boilerplate', tone: 'dark',
    desc: 'Auth, billing, teams and settings — ready to extend.', stack: ['Next.js', 'Stripe', 'Auth'],
    pages: ['Landing', 'Sign in', 'App', 'Billing', 'Team', 'Settings'],
    features: ['Landing page with pricing', 'Email and Google sign-in', 'Stripe subscriptions', 'Team invites and roles'],
    prompt: 'A SaaS starter kit with a marketing landing page and pricing, email and Google sign-in, Stripe subscriptions with a billing portal, team invitations with roles, and account settings — a clean base to build a product on.',
  },
  {
    id: 'booking', name: 'Booking & Scheduling', category: 'SaaS', badge: null, added: 1, preview: 'booking', tone: 'light',
    desc: 'Let clients book slots, with reminders and approvals.', stack: ['Next.js', 'PostgreSQL', 'Email'],
    pages: ['Booking page', 'Calendar', 'Services', 'Clients', 'Settings'],
    features: ['Public booking page with available slots', 'Owner approval and calendar view', 'Email confirmations and reminders', 'Services with durations and prices'],
    prompt: 'A booking app where clients reserve 30-minute slots for a service on a public booking page, the owner approves or declines requests in a calendar view, and both get email confirmations and reminders.',
  },
  {
    id: 'restaurant', name: 'Restaurant & Ordering', category: 'E-commerce', badge: null, added: 0, preview: 'restaurant', tone: 'dark',
    desc: 'Menu, online orders and table reservations.', stack: ['Next.js', 'Stripe', 'PostgreSQL'],
    pages: ['Home', 'Menu', 'Order', 'Reservations', 'Kitchen view'],
    features: ['Menu with categories and photos', 'Online ordering for pickup', 'Table reservations', 'Kitchen view of incoming orders'],
    prompt: 'A restaurant website with a menu by category with photos and prices, online ordering for pickup with card payment, table reservations, and a kitchen screen that shows incoming orders in real time.',
  },
];

export const STACKS = [...new Set(TEMPLATES.flatMap((t) => t.stack))].sort();
