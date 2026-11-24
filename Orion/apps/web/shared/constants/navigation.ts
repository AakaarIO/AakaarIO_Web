import {
  BarChart3,
  Bell,
  Blocks,
  BrainCircuit,
  Calendar,
  CheckSquare,
  Contact,
  Heart,
  LayoutDashboard,
  Mail,
  Settings,
  Sparkles,
  Target,
  TrendingUp,
  UsersRound,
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
}

/** Primary CRM destinations — the sidebar's main group. */
export const mainNavItems: NavItem[] = [
  { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
  { label: "Leads", href: "/leads", icon: Target },
  { label: "Team", href: "/team", icon: UsersRound },
  { label: "Sync-up", href: "/sync-up", icon: Video },
  { label: "Deals", href: "/deals", icon: BarChart3 },
  { label: "Contacts & Companies", href: "/contacts", icon: Contact },
  { label: "Tasks", href: "/tasks", icon: CheckSquare },
  { label: "Calendar", href: "/calendar", icon: Calendar },
  { label: "Reports", href: "/reports", icon: BarChart3 },
  { label: "Analytics", href: "/analytics", icon: TrendingUp },
  { label: "AI Assistant", href: "/ai", icon: Sparkles, badge: "NEW" },
  { label: "Automations", href: "/automations", icon: Workflow },
];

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
  { label: "Connectors", href: "/connectors", icon: Blocks },
  { label: "Habits", href: "/habits", icon: Heart },
  { label: "Notifications", href: "/notifications", icon: Bell },
  { label: "Settings", href: "/settings", icon: Settings },
];
