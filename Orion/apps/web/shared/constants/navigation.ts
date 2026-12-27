import {
  BarChart3,
  Bell,
  Blocks,
  BrainCircuit,
  Building2,
  Calendar,
  CalendarRange,
  CheckSquare,
  Contact,
  GitBranch,
  Heart,
  LayoutDashboard,
  FileSignature,
  Mail,
  Settings,
  ShieldCheck,
  ShieldHalf,
  Sparkles,
  Target,
  TrendingUp,
  UsersRound,
  Vault,
  Video,
  Workflow,
  type LucideIcon,
} from "lucide-react";

import {
  dataBeltHref,
  dataBeltSections,
} from "@/features/data-belt/constants/sections";

export interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  badge?: string;
  /** Hidden from people without this permission (the server refuses them anyway). */
  needs?: string;
  /** Hidden from people below this access level (3 is Manager). */
  minLevel?: number;
}

/** Primary CRM destinations — the sidebar's main group. */
export const mainNavItems: NavItem[] = [
  // The sidebar names this one after the person's level.
  { label: "My Panel", href: "/panel", icon: ShieldCheck },
  { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
  { label: "Company", href: "/company", icon: Building2, needs: "company" },
  { label: "Leads", href: "/leads", icon: Target },
  { label: "Team", href: "/team", icon: UsersRound },
  { label: "Sync-up", href: "/sync-up", icon: Video },
  { label: "Deals", href: "/deals", icon: BarChart3 },
  { label: "Contacts & Companies", href: "/contacts", icon: Contact },
  { label: "Tasks", href: "/tasks", icon: CheckSquare },
  { label: "GitHub", href: "/github", icon: GitBranch, needs: "github:read" },
  { label: "Sessions", href: "/sessions", icon: CalendarRange },
  { label: "Vault", href: "/vault", icon: Vault, needs: "vault" },
  { label: "Calendar", href: "/calendar", icon: Calendar },
  { label: "Inbox", href: "/inbox", icon: Mail, minLevel: 3, badge: "NEW" },
  // Shown only to people who have an agreement to sign (or have signed one), and to Admins and Owners.
  { label: "Agreements", href: "/agreements", icon: FileSignature },
  { label: "Reports", href: "/reports", icon: BarChart3 },
  { label: "Analytics", href: "/analytics", icon: TrendingUp, needs: "analytics:read" },
  { label: "AI Assistant", href: "/ai", icon: Sparkles, badge: "NEW" },
  { label: "Automations", href: "/automations", icon: Workflow, needs: "automations:read|automations:own" },
];

/** Below this permission the whole Data Belt group is hidden. */
export const DATA_BELT_NEEDS = "pipelines:write|databelt:read";

/** Data platform surfaces. Scaffolded routes — see features/data-belt. */
export const dataBeltNavItems: NavItem[] = dataBeltSections.map((section) => ({
  label: section.label,
  href: dataBeltHref(section.slug),
  icon: section.icon,
}));

/** Workspace tooling — secondary group, keeps every route reachable. */
export const secondaryNavItems: NavItem[] = [
  { label: "Intelligence", href: "/intelligence", icon: BrainCircuit },
  { label: "Emails", href: "/emails", icon: Mail },
  { label: "Connectors", href: "/connectors", icon: Blocks, needs: "integrations:read" },
  { label: "Security & Access", href: "/security", icon: ShieldHalf, needs: "aegis:read" },
  { label: "Habits", href: "/habits", icon: Heart },
  { label: "Notifications", href: "/notifications", icon: Bell },
  { label: "Settings", href: "/settings", icon: Settings },
];
