import { CalendarDays, CheckSquare, Contact, Gauge, Github, Handshake, Layers, UserPlus, type LucideIcon } from "lucide-react";

import { aiConnectors } from "@/features/ai";
import type { NovaOverview } from "./api";

/** What Nova can really look in (apps/crm_api/services/nova_tools.py), for this person. */
export interface NovaSource {
  id: string;
  name: string;
  description: string;
  group: "orion" | "code" | "later";
  state: "connected" | "available" | "soon";
  items: string[];
  /** A question it can answer. */
  ask?: string;
  href?: string;
  icon: LucideIcon;
  gradient?: string;
}

const ORION: (Omit<NovaSource, "group" | "state"> & { needs: string })[] = [
  { id: "tasks", name: "Tasks", needs: "tasks:read", icon: CheckSquare, href: "/tasks", description: "Who has what, what is late, and what is waiting for approval.", items: ["Tasks", "Due dates", "Workload"], ask: "What is late, and who has it?" },
  { id: "sessions", name: "Sessions", needs: "tasks:read", icon: Layers, href: "/sessions", description: "Each planned period of work, and whether it is on track.", items: ["Progress", "Late work"], ask: "How is each session going?" },
  { id: "performance", name: "Performance", needs: "tasks:read", icon: Gauge, href: "/panel", description: "Finished early, on time or late. You see only the people you may see.", items: ["On time", "Delays"], ask: "How did the last 30 days go?" },
  { id: "calendar", name: "Calendar", needs: "tasks:read", icon: CalendarDays, href: "/calendar", description: "Meetings and events, up to two months ahead.", items: ["Meetings", "Events"], ask: "What meetings are there this week?" },
  { id: "deals", name: "Deals", needs: "deals:read", icon: Handshake, href: "/deals", description: "The pipeline by stage, recent wins and losses, and deals gone quiet.", items: ["Pipeline", "Amounts", "Stages"], ask: "Which open deals have gone quiet?" },
  { id: "leads", name: "Leads", needs: "leads:read", icon: UserPlus, href: "/leads", description: "Leads by score, status, source and owner.", items: ["Scores", "Sources", "Owners"], ask: "Which leads should I call first?" },
  { id: "contacts", name: "Contacts", needs: "contacts:read", icon: Contact, href: "/contacts", description: "People and the companies they belong to.", items: ["People", "Companies"], ask: "Find contacts with no company" },
];

export function novaSources(nova: NovaOverview, can: (code: string) => boolean): NovaSource[] {
  const repositories = nova.repositories;
  return [
    ...ORION.filter((s) => can(s.needs)).map(({ needs: _needs, ...s }) => ({ ...s, group: "orion" as const, state: "connected" as const })),
    {
      id: "github", name: "GitHub", icon: Github, group: "code", href: "/connectors/github",
      state: repositories.length ? "connected" : "available",
      description: repositories.length ? `Code, issues, pull requests and the board of ${repositories.join(", ")}.` : "Connect a repository to ask about code, issues and releases.",
      items: repositories.length ? ["Code", "Issues", "Pull requests", "Board"] : [],
      ask: repositories.length ? `What changed in ${repositories[0].split("/").pop()} this week?` : undefined,
    },
    ...aiConnectors.filter((c) => c.id !== "github").map((c) => ({ id: c.id, name: c.name, description: c.description, group: "later" as const, state: "soon" as const, items: [], icon: Layers, gradient: c.gradient })),
  ];
}

/** Questions that make Nova look in several places at once. */
export const playbooks = [
  { title: "Morning brief", description: "What is late, what is due today, and today’s meetings.", from: ["Tasks", "Calendar"], ask: "Brief me for today: what is late, what is due today, and which meetings I have. Say what to do first." },
  { title: "What is slipping", description: "Sessions at risk, overloaded people and quiet deals.", from: ["Sessions", "Tasks", "Deals"], ask: "What is slipping? Check sessions at risk, who has the most late work, and open deals that have gone quiet." },
  { title: "Sales this month", description: "The pipeline, recent wins and losses, and where leads come from.", from: ["Deals", "Leads"], ask: "Summarise sales: the pipeline by stage, what closed in the last 30 days, and which lead sources convert." },
  { title: "Release notes", description: "Written from the pull requests merged this week.", from: ["GitHub"], ask: "Write short release notes from the pull requests merged in the last 7 days.", github: true },
];
