"use client";

import { useEffect, useMemo, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Command } from "cmdk";
import {
  ArrowRight,
  Building2,
  CheckSquare,
  Contact,
  Handshake,
  Keyboard,
  Plus,
  Sparkles,
  Target,
  type LucideIcon,
} from "lucide-react";
import { useAppStore } from "@/store/app-store";
import { mainNavItems, secondaryNavItems } from "@/shared/constants/navigation";
import { useCan } from "@/features/access/api";
import { fullName, useCompanies, useContacts, useDeals, useLeads, useTasks } from "@/features/crm/api";
import { usePersistedState } from "@/shared/hooks/use-persisted-state";
import { startNewItem } from "@/shared/components/layout/keyboard-shortcuts";
import { useNovaReady } from "@/features/nova/api";

/** Ctrl/Cmd+K: jump to any page, record or action. */

interface RecordItem {
  key: string;
  kind: "Lead" | "Deal" | "Contact" | "Company" | "Task";
  label: string;
  hint: string;
  href: string;
  createdAt: string;
}

const KIND_ICON: Record<RecordItem["kind"], LucideIcon> = {
  Lead: Target,
  Deal: Handshake,
  Contact: Contact,
  Company: Building2,
  Task: CheckSquare,
};

const RECENT_KEY = "orion:palette-recent";
const RECENT_MAX = 6;
/** Records listed per kind before the user types; searching looks through all. */
const IDLE_PER_KIND = 3;

const groupClass =
  "[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-widest [&_[cmdk-group-heading]]:text-muted-foreground";
const itemClass =
  "flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-foreground transition-colors aria-selected:bg-primary/10 aria-selected:text-primary";

export function CommandPalette() {
  const open = useAppStore((state) => state.commandPaletteOpen);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        const state = useAppStore.getState();
        if (state.commandPaletteOpen) {
          e.preventDefault();
          state.setCommandPaletteOpen(false);
        }
        return;
      }
      if ((e.key.toLowerCase() === "k" || e.code === "KeyK") && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        const state = useAppStore.getState();
        state.setCommandPaletteOpen(!state.commandPaletteOpen);
      }
    };
    window.addEventListener("keydown", down, { capture: true });
    return () => window.removeEventListener("keydown", down, { capture: true });
  }, []);

  // mounted only while open, so record lists load on first use, not on every page
  return open ? <PaletteBody /> : null;
}

function useRecords(): RecordItem[] {
  const leads = useLeads().data;
  const deals = useDeals().data;
  const contacts = useContacts().data;
  const companies = useCompanies().data;
  const tasks = useTasks().data;
  return useMemo(
    () => [
      ...(leads ?? []).map((l) => ({
        key: `lead:${l.id}`, kind: "Lead" as const, label: fullName(l.first_name, l.last_name),
        hint: l.company_name ?? l.email ?? "", href: `/leads?lead=${l.id}`, createdAt: l.created_at,
      })),
      ...(deals ?? []).map((d) => ({
        key: `deal:${d.id}`, kind: "Deal" as const, label: d.name, hint: d.status.toLowerCase(), href: `/deals?deal=${d.id}`, createdAt: d.created_at,
      })),
      ...(contacts ?? []).map((c) => ({
        key: `contact:${c.id}`, kind: "Contact" as const, label: fullName(c.first_name, c.last_name),
        hint: c.title ?? c.email ?? "", href: `/contacts?contact=${c.id}`, createdAt: c.created_at,
      })),
      ...(companies ?? []).map((c) => ({
        key: `company:${c.id}`, kind: "Company" as const, label: c.name, hint: c.industry ?? c.domain ?? "",
        href: `/contacts?company=${c.id}`, createdAt: c.created_at,
      })),
      ...(tasks ?? []).map((t) => ({
        key: `task:${t.id}`, kind: "Task" as const, label: t.title, hint: t.status === "COMPLETED" ? "completed" : "open",
        href: `/tasks?task=${t.id}`, createdAt: t.created_at,
      })),
    ],
    [leads, deals, contacts, companies, tasks],
  );
}

function PaletteBody() {
  const can = useCan();
  const router = useRouter();
  const novaReady = useNovaReady();
  const pathname = usePathname();
  const setOpen = useAppStore((state) => state.setCommandPaletteOpen);
  const [search, setSearch] = useState("");
  const [recentKeys, setRecentKeys] = usePersistedState<string[]>(RECENT_KEY, []);
  const records = useRecords();

  const byKey = useMemo(() => new Map(records.map((r) => [r.key, r])), [records]);
  const recent = recentKeys.map((k) => byKey.get(k)).filter((r): r is RecordItem => Boolean(r));
  const searching = search.trim().length > 0;
  const listed = useMemo(() => {
    // cmdk filters what is mounted; a cap keeps typing smooth on big workspaces
    if (searching) return records.slice(0, 600);
    // newest few of each kind, so the empty palette stays short
    const seen = new Map<string, number>();
    return records
      .toSorted((a, b) => b.createdAt.localeCompare(a.createdAt))
      .filter((r) => {
        const n = seen.get(r.kind) ?? 0;
        seen.set(r.kind, n + 1);
        return n < IDLE_PER_KIND;
      });
  }, [records, searching]);

  const close = () => setOpen(false);
  const go = (href: string) => {
    router.push(href);
    close();
  };
  const openRecord = (record: RecordItem) => {
    setRecentKeys((keys) => [record.key, ...keys.filter((k) => k !== record.key)].slice(0, RECENT_MAX));
    go(record.href);
  };
  const create = (href: string) => {
    close();
    startNewItem(href, router, pathname);
  };
  const showShortcuts = () => {
    close();
    // the shortcut provider owns the help sheet
    window.setTimeout(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "?" })), 0);
  };

  const actions: { label: string; icon: LucideIcon; run: () => void; keywords: string[] }[] = [
    { label: "New lead", icon: Plus, run: () => create("/leads"), keywords: ["create", "add", "lead"] },
    { label: "New deal", icon: Plus, run: () => create("/deals"), keywords: ["create", "add", "deal", "opportunity"] },
    { label: "New task", icon: Plus, run: () => create("/tasks"), keywords: ["create", "add", "task", "todo"] },
    ...(novaReady === false ? [] : [{ label: "Ask Nova", icon: Sparkles, run: () => go("/ai"), keywords: ["ai", "assistant", "chat"] }]),
    { label: "Keyboard shortcuts", icon: Keyboard, run: showShortcuts, keywords: ["help", "keys", "hotkeys"] },
  ];

  const recordItem = (record: RecordItem, prefix: string) => {
    const Icon = KIND_ICON[record.kind];
    return (
      <Command.Item
        key={`${prefix}${record.key}`}
        value={`${prefix}${record.key} ${record.label} ${record.hint} ${record.kind}`}
        onSelect={() => openRecord(record)}
        className={itemClass}
      >
        <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
        <span className="truncate">{record.label}</span>
        {record.hint ? <span className="truncate text-xs text-muted-foreground">{record.hint}</span> : null}
        <span className="ml-auto shrink-0 text-xs text-muted-foreground">{record.kind}</span>
      </Command.Item>
    );
  };

  return (
    <div className="fixed inset-0 z-50">
      <div className="absolute inset-0 bg-surface-overlay backdrop-blur-sm" onClick={close} />
      <div className="relative mx-auto mt-[15dvh] max-w-xl px-4">
        <Command label="Command palette" className="overflow-hidden rounded-xl border border-border bg-card shadow-floating">
          <Command.Input
            autoFocus
            value={search}
            onValueChange={setSearch}
            placeholder="Search pages, records and actions…"
            className="h-12 w-full border-b border-border bg-transparent px-4 text-sm text-foreground outline-none placeholder:text-muted-foreground"
          />
          <Command.List className="max-h-[60dvh] overflow-y-auto p-2">
            <Command.Empty className="py-8 text-center text-sm text-muted-foreground">No results found.</Command.Empty>

            <Command.Group heading="Actions" className={groupClass}>
              {actions.map((action) => (
                <Command.Item key={action.label} value={action.label} keywords={action.keywords} onSelect={action.run} className={itemClass}>
                  <action.icon className="h-4 w-4 text-muted-foreground" />
                  <span>{action.label}</span>
                  <ArrowRight className="ml-auto h-3 w-3 text-muted-foreground" />
                </Command.Item>
              ))}
            </Command.Group>

            {recent.length > 0 && !searching ? (
              <Command.Group heading="Recent" className={groupClass}>
                {recent.map((record) => recordItem(record, "recent:"))}
              </Command.Group>
            ) : null}

            <Command.Group heading="Pages" className={groupClass}>
              {[...mainNavItems, ...secondaryNavItems].filter((item) => can(item.needs)).map((item) => (
                <Command.Item key={item.href} value={`page ${item.label} ${item.href}`} onSelect={() => go(item.href)} className={itemClass}>
                  <item.icon className="h-4 w-4 text-muted-foreground" />
                  <span>{item.label}</span>
                </Command.Item>
              ))}
            </Command.Group>

            {listed.length > 0 ? (
              <Command.Group heading={searching ? "Records" : "Newest records"} className={groupClass}>
                {listed.map((record) => recordItem(record, ""))}
              </Command.Group>
            ) : null}
          </Command.List>

          <div className="flex items-center justify-between gap-3 border-t border-border px-4 py-2">
            <p className="text-xs text-muted-foreground">↑ ↓ to move · Enter to open · Esc to close</p>
            <p className="text-xs text-muted-foreground">Press ? for shortcuts</p>
          </div>
        </Command>
      </div>
    </div>
  );
}
