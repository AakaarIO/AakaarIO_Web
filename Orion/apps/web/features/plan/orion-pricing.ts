/**
 * ORION pricing — from "ORION_Pricing_Architecture.xlsx" (sheets: ORION Plans,
 * Feature Matrix, ORION Add-ons, Price Calculator; prices checked 19–20 Sep 2026).
 * The same figures are in AakaarIO's price book (API-Server/app/billing/pricebook.py),
 * where ORION is billed. Prices are monthly, in ₹, excluding GST (18%).
 */

export type OrionPlanId = "orion_basic" | "orion_pro";

export interface OrionPlan {
  id: OrionPlanId;
  name: string;
  priceLabel: string; // as the sheet states it
  base: number; // base price used by the estimator (includes `usersIncluded`)
  usd: string;
  usersIncluded: number;
  extraUser: number; // ₹ per extra user / month
  maxUsers: number;
  audience: string;
  offering: string;
  highlights: string[];
  connectorsIncluded: number; // estimator: connectors in the plan before extras are charged
  automationPacksIncluded: number;
}

export const ORION_PLANS: OrionPlan[] = [
  {
    id: "orion_basic",
    name: "ORION Basic",
    priceLabel: "₹8,000–₹12,000",
    base: 8000,
    usd: "from $99",
    usersIncluded: 10,
    extraUser: 700,
    maxUsers: 25,
    audience: "Small sales teams replacing spreadsheets and WhatsApp follow-ups.",
    offering: "CRM: leads, contacts, companies, deals, pipeline, tasks, activities, reports and dashboards.",
    highlights: [
      "10 users included · ₹700 per extra user, up to 25",
      "Nova AI Basic — 500 queries / month",
      "Workforce: 10 seats",
      "Intelligence: standard reports",
      "Git connector + basic connectors",
      "Data export and India consent / erasure tools (DPDP)",
      "Email support, 24-hour response",
    ],
    connectorsIncluded: 3,
    automationPacksIncluded: 0,
  },
  {
    id: "orion_pro",
    name: "ORION Pro",
    priceLabel: "≈ ₹20,000+",
    base: 20000,
    usd: "from $259",
    usersIncluded: 20,
    extraUser: 900,
    maxUsers: 60,
    audience: "Growing teams that need automation and Google / Microsoft workflows.",
    offering: "Advanced CRM and workflows, API and webhooks, advanced pipelines and reporting — everything in Basic.",
    highlights: [
      "20 users included · ₹900 per extra user, up to 60",
      "Nova AI Pro — 2,000 queries / month",
      "Workforce: 20 seats",
      "Intelligence Pro — 10–15 reports / dashboards",
      "Automation — 10,000 runs / month included",
      "Google Workspace (Gmail, Calendar, Drive), Microsoft 365 and Git",
      "Priority chat support, 4 business hours",
    ],
    connectorsIncluded: 6,
    automationPacksIncluded: 1,
  },
];

export type Cell = "yes" | "no" | "addon" | string;

export const FEATURE_MATRIX: { feature: string; basic: Cell; pro: Cell; note?: string }[] = [
  { feature: "Leads, contacts, companies", basic: "yes", pro: "yes" },
  { feature: "Deals and sales pipeline", basic: "yes", pro: "Advanced", note: "Pro: multiple pipelines, stage rules, forecasting." },
  { feature: "Tasks and activities", basic: "yes", pro: "yes" },
  { feature: "Reports and dashboards", basic: "Basic", pro: "Advanced" },
  { feature: "Workforce management", basic: "10 seats", pro: "20 seats", note: "Packs: +10 / +25 / +50 seats." },
  { feature: "Nova AI", basic: "Basic", pro: "Pro", note: "Basic 500 queries; Pro 2,000; Max add-on for Pro." },
  { feature: "Intelligence", basic: "Basic", pro: "Pro", note: "Pro add-on for Basic; Max add-on for Pro." },
  { feature: "Workflow automation", basic: "addon", pro: "yes", note: "Pro includes 10,000 runs / month." },
  { feature: "Git integration", basic: "yes", pro: "yes" },
  { feature: "Google Workspace (Gmail, Calendar, Drive)", basic: "no", pro: "yes", note: "Restricted scopes need Google CASA review before launch." },
  { feature: "Microsoft 365 (Mail, Calendar)", basic: "no", pro: "yes" },
  { feature: "Slack / Jira / Notion", basic: "addon", pro: "addon", note: "Per connector." },
  { feature: "MCP connectors", basic: "addon", pro: "addon", note: "Variable." },
  { feature: "WhatsApp Business connector", basic: "addon", pro: "addon", note: "Meta message fees passed through + handling." },
  { feature: "API / webhooks", basic: "Limited", pro: "yes" },
  { feature: "Data Belt", basic: "no", pro: "addon", note: "From ₹25,000 / month; needs data-volume scoping." },
  { feature: "Storage optimisation", basic: "addon", pro: "addon", note: "₹599 / ₹999 / ₹1,799." },
  { feature: "India consent, erasure and export tools (DPDP)", basic: "yes", pro: "yes" },
  { feature: "Support", basic: "Email", pro: "Priority chat", note: "Basic 24 h; Pro 4 business hours." },
  { feature: "SLA / SSO / audit logs", basic: "no", pro: "no", note: "AakaarIO Enterprise / Ecosystem only." },
  { feature: "Maximum users", basic: "25", pro: "60", note: "Above that → AakaarIO Enterprise." },
];

export interface OrionAddon {
  /** AakaarIO billing id (API-Server/app/billing/pricebook.py) — what the cart buys */
  id: string;
  /** how many one order may carry (packs, connectors); 1 for flat add-ons */
  maxQty: number;
  /** priced after scoping: requested, not bought from the cart */
  quote?: boolean;
  /** this card buys another billing line (an MCP connector is a standard connector) */
  via?: string;
  /** one at a time within a group (Nova, Intelligence, Storage tiers) */
  tier?: string;
  name: string;
  price: string;
  billing: string;
  detail: string;
  plans: ("Basic" | "Pro")[];
  group: "AI" | "Team" | "Insight" | "Automation" | "Connectors" | "Data";
}

export const ORION_ADDONS: OrionAddon[] = [
  { id: "nova_pro", maxQty: 1, tier: "nova", group: "AI", name: "Nova AI Pro", price: "₹1,000", billing: "per month · +1,000 queries", detail: "Pro-grade model blend and deeper CRM context.", plans: ["Basic"] },
  { id: "nova_max", maxQty: 1, tier: "nova", group: "AI", name: "Nova AI Max", price: "₹2,500", billing: "per month · +2,000 queries, ₹1.50 / query over", detail: "Deepest analytics and cross-object reasoning.", plans: ["Pro"] },
  { id: "wf_10", maxQty: 10, group: "Team", name: "Workforce +10 seats", price: "₹1,000", billing: "per pack / month", detail: "Workforce seats beyond those included.", plans: ["Basic", "Pro"] },
  { id: "wf_25", maxQty: 10, group: "Team", name: "Workforce +25 seats", price: "₹2,000", billing: "per pack / month", detail: "Workforce seats beyond those included.", plans: ["Basic", "Pro"] },
  { id: "wf_50", maxQty: 10, group: "Team", name: "Workforce +50 seats", price: "₹3,000", billing: "per pack / month", detail: "Workforce seats beyond those included.", plans: ["Basic", "Pro"] },
  { id: "intel_pro", maxQty: 1, tier: "intelligence", group: "Insight", name: "Intelligence Pro", price: "₹599", billing: "per month", detail: "10–15 reports and dashboards.", plans: ["Basic"] },
  { id: "intel_max", maxQty: 1, tier: "intelligence", group: "Insight", name: "Intelligence Max", price: "₹999", billing: "per month", detail: "Unlimited reports and dashboards (fair use).", plans: ["Pro"] },
  { id: "storage_basic", maxQty: 1, tier: "storage", group: "Data", name: "Storage Optimisation Basic", price: "₹599", billing: "per month", detail: "Storage tiering, compaction and cost optimisation.", plans: ["Basic", "Pro"] },
  { id: "storage_pro", maxQty: 1, tier: "storage", group: "Data", name: "Storage Optimisation Pro", price: "₹999", billing: "per month", detail: "Storage tiering, compaction and cost optimisation.", plans: ["Basic", "Pro"] },
  { id: "storage_max", maxQty: 1, tier: "storage", group: "Data", name: "Storage Optimisation Max", price: "₹1,799", billing: "per month", detail: "Storage tiering, compaction and cost optimisation.", plans: ["Pro"] },
  { id: "automation", maxQty: 20, group: "Automation", name: "Automation — 10,000 runs", price: "₹1,499", billing: "per pack / month", detail: "Workflow automation on AakaarIO's own engine. Pro includes one pack.", plans: ["Basic", "Pro"] },
  { id: "conn_std", maxQty: 20, group: "Connectors", name: "Standard connector", price: "₹499", billing: "per connector / month", detail: "Slack, Notion and similar.", plans: ["Basic", "Pro"] },
  { id: "conn_prem", maxQty: 20, group: "Connectors", name: "Premium connector", price: "₹999", billing: "per connector / month", detail: "Jira, Salesforce, Tally-class APIs.", plans: ["Basic", "Pro"] },
  { id: "mcp", via: "conn_std", maxQty: 20, group: "Connectors", name: "MCP connector", price: "From ₹499", billing: "per connector / month", detail: "Model Context Protocol connections — billed as a standard connector.", plans: ["Basic", "Pro"] },
  { id: "whatsapp", maxQty: 1, group: "Connectors", name: "WhatsApp Business", price: "₹999", billing: "per month + Meta fees", detail: "Inbox, templates, campaigns. Meta fees at cost +15% (marketing ≈ ₹1.00, utility ≈ ₹0.13 per message).", plans: ["Basic", "Pro"] },
  { id: "data_belt", maxQty: 1, quote: true, group: "Data", name: "Data Belt", price: "From ₹25,000", billing: "per month · scoped", detail: "Ingestion, transformation and a warehouse for CRM + external data, scoped by data volume.", plans: ["Pro"] },
];

/** Estimator prices (sheet "Price Calculator"). */
export const ESTIMATOR = {
  connector: 499,
  automationPack: 1499,
  workforcePack10: 1000,
  nova: { None: 0, Pro: 1000, Max: 2500 } as Record<string, number>,
  intelligence: { None: 0, Pro: 599, Max: 999 } as Record<string, number>,
  storage: { None: 0, Basic: 599, Pro: 999, Max: 1799 } as Record<string, number>,
  whatsapp: 999,
  gst: 0.18,
  annualDiscount: 0.2,
};

export const PRICING_NOTES = [
  "Prices are per month and exclude GST (18%). Annual billing is 20% off; monthly is at list.",
  "Above 60 users, Data Belt at scale, dedicated infrastructure or an SLA → AakaarIO Enterprise / Ecosystem.",
  "WhatsApp is a pass-through: Meta charges per delivered template message, billed at cost +15%.",
  "ORION is billed through your AakaarIO account — plans and add-ons are managed in AakaarIO billing.",
];

/** ₹ per month of one unit, for the cart estimate (the server prices the order). */
export const ADDON_PRICE: Record<string, number> = {
  nova_pro: 1000, nova_max: 2500, wf_10: 1000, wf_25: 2000, wf_50: 3000, intel_pro: 599, intel_max: 999,
  storage_basic: 599, storage_pro: 999, storage_max: 1799, automation: 1499, conn_std: 499, conn_prem: 999, whatsapp: 999,
};

export const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
