"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  ArrowUpRight,
  CalendarDays,
  Circle,
  Database,
  FileText,
  Github,
  Layers,
  Mail,
  MessageSquare,
  Send,
  Sparkles,
  SquareKanban,
  Users,
  Video,
  X,
  type LucideIcon,
} from "lucide-react";

import { cn } from "@/shared/lib/utils";
import {
  aiConnectors,
  connectorPlaybooks,
  type AIConnector,
  type ConnectorCategory,
} from "@/features/ai";
import { ConnectorBoard } from "@/features/ai/components/connector-board";

const connectorIconMap: Record<string, LucideIcon> = {
  slack: MessageSquare,
  jira: SquareKanban,
  github: Github,
  "google-calendar": CalendarDays,
  "google-meet": Video,
  gmail: Mail,
  notion: FileText,
  salesforce: Database,
  hubspot: Users,
  "google-drive": Layers,
  linear: Circle,
  "microsoft-teams": MessageSquare,
};

const categoryIconMap: Record<ConnectorCategory, LucideIcon> = {
  communication: MessageSquare,
  "project-management": SquareKanban,
  code: Github,
  calendar: CalendarDays,
  documents: FileText,
  crm: Database,
  storage: Layers,
};

function iconFor(connector: AIConnector) {
  return connectorIconMap[connector.id] ?? categoryIconMap[connector.category];
}

/**
 * What the user is looking at right now, so the assistant can offer prompts
 * about this page instead of the same four generic ones everywhere.
 */
const pageContext: Record<string, { label: string; prompts: string[] }> = {
  "/dashboard": {
    label: "Dashboard",
    prompts: [
      "Summarise what changed across my workspace today",
      "Which deals need attention this week?",
    ],
  },
  "/leads": {
    label: "Leads",
    prompts: [
      "Which leads should I prioritise today?",
      "Draft a first-touch email for my newest lead",
    ],
  },
  "/deals": {
    label: "Deals",
    prompts: [
      "Which deals are at risk of slipping?",
      "Summarise my pipeline by stage",
    ],
  },
  "/contacts": {
    label: "Contacts",
    prompts: [
      "Who have I not contacted in 30 days?",
      "Draft a check-in note for my top account",
    ],
  },
  "/tasks": {
    label: "Tasks",
    prompts: [
      "What is blocked and who owns it?",
      "Turn my overdue tasks into a plan for today",
    ],
  },
  "/calendar": {
    label: "Calendar",
    prompts: [
      "Where is my focus time this week?",
      "Prepare me for my next meeting",
    ],
  },
  "/reports": {
    label: "Reports",
    prompts: [
      "What stands out in this month's numbers?",
      "Draft a summary of this report for the team",
    ],
  },
  "/analytics": {
    label: "Analytics",
    prompts: [
      "Explain the biggest change in conversion",
      "Which channel is trending down?",
    ],
  },
};

const fallbackContext = {
  label: "Workspace",
  prompts: [
    "Brief me across Slack, Jira, GitHub, and Calendar",
    "Find blockers and create follow-up actions",
  ],
};

export function AssistantOrb() {
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const panelRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const context = useMemo(() => {
    const key = Object.keys(pageContext).find(
      (route) => pathname === route || pathname.startsWith(`${route}/`),
    );
    return key ? pageContext[key] : fallbackContext;
  }, [pathname]);

  const liveCount = aiConnectors.filter(
    (connector) => connector.status === "connected",
  ).length;

  // Cmd/Ctrl+J toggles the assistant. The command palette already owns K.
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "j") {
        event.preventDefault();
        setOpen((value) => !value);
      }
      if (event.key === "Escape") setOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // The assistant is an overlay, not a destination: clicking the page behind it
  // should dismiss it rather than trap the user.
  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      if (!panelRef.current?.contains(event.target as Node)) setOpen(false);
    }
    window.addEventListener("pointerdown", onPointerDown);
    return () => window.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  function ask(prompt: string) {
    const value = prompt.trim();
    if (!value) return;
    setInput("");
    setOpen(false);
    router.push(`/ai?prompt=${encodeURIComponent(value)}`);
  }

  return (
    <>
      {open ? (
        <div
          ref={panelRef}
          role="dialog"
          aria-label="Nova assistant"
          className="neon-panel fixed bottom-[calc(6rem+env(safe-area-inset-bottom)+var(--keyboard-inset))] right-5 max-h-[calc(100dvh-8rem-var(--keyboard-inset))] overflow-y-auto z-50 flex w-[360px] max-w-[calc(100vw-2.5rem)] flex-col gap-3 rounded-3xl p-4 shadow-floating"
        >
          <header className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                <Sparkles className="h-4 w-4 text-primary" />
                Nova
              </p>
              <p className="mt-0.5 truncate text-xs text-muted-foreground">
                {liveCount} sources live · viewing {context.label}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close assistant"
              className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-muted-foreground transition hover:bg-foreground/[0.08] hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          </header>

          <ConnectorBoard
            compact
            connectors={aiConnectors}
            iconFor={iconFor}
            flowCount={connectorPlaybooks.length}
            onSelect={(connector) => {
              // Close before navigating; the panel is an overlay, not a place
              // you should arrive on the next page still holding.
              setOpen(false);
              router.push(`/ai?connector=${encodeURIComponent(connector.id)}`);
            }}
            onAsk={() =>
              ask(
                liveCount
                  ? `Brief me across ${aiConnectors
                      .filter((connector) => connector.status === "connected")
                      .map((connector) => connector.name)
                      .join(", ")}. What changed and what should I do next?`
                  : "Brief me on my workspace. What changed and what should I do next?",
              )
            }
          />

          <div className="flex flex-col gap-1.5">
            {context.prompts.map((prompt) => (
              <button
                key={prompt}
                type="button"
                onClick={() => ask(prompt)}
                className="flex items-center gap-2 rounded-xl border border-border/70 bg-foreground/[0.03] px-3 py-2 text-left text-xs text-muted-foreground transition hover:border-primary/30 hover:text-foreground"
              >
                <Sparkles className="h-3.5 w-3.5 shrink-0 text-primary" />
                <span className="truncate">{prompt}</span>
              </button>
            ))}
          </div>

          <form
            onSubmit={(event) => {
              event.preventDefault();
              ask(input);
            }}
            className="orion-glass-control flex items-center gap-2 rounded-xl px-3 py-2 transition"
          >
            <input
              ref={inputRef}
              value={input}
              onChange={(event) => setInput(event.target.value)}
              placeholder={`Ask about ${context.label.toLowerCase()}...`}
              className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
            />
            <button
              type="submit"
              aria-label="Send to Nova"
              disabled={!input.trim()}
              className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground transition hover:brightness-110 disabled:opacity-40"
            >
              <Send className="h-3.5 w-3.5" />
            </button>
          </form>

          <button
            type="button"
            onClick={() => {
              setOpen(false);
              router.push("/ai");
            }}
            className="flex items-center justify-center gap-1.5 border-t border-border pt-3 text-xs text-primary transition hover:text-primary/80"
          >
            Open full assistant
            <ArrowUpRight className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}

      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-label={open ? "Close Nova assistant" : "Open Nova assistant"}
        aria-expanded={open}
        title="Nova assistant (Ctrl+J)"
        className={cn(
          "fixed bottom-[calc(1.25rem+env(safe-area-inset-bottom)+var(--keyboard-inset))] right-5 z-50 grid h-14 w-14 place-items-center rounded-full border border-primary/40 bg-background/80 shadow-floating backdrop-blur-xl transition hover:scale-105 active:scale-95",
          open && "ring-2 ring-primary/60",
        )}
      >
        <span className="absolute inset-0 rounded-full bg-primary/15 blur-md" />
        <Sparkles className="relative h-6 w-6 text-primary" />
        {liveCount > 0 ? (
          <span className="absolute -right-0.5 -top-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-primary px-1 text-xs font-bold text-primary-foreground">
            {liveCount}
          </span>
        ) : null}
      </button>
    </>
  );
}
