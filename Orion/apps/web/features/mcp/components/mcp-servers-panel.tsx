"use client";

import { useMemo, useState } from "react";
import { Input } from "@/shared/components/ui/input";
import { mcpServers } from "../constants/servers";
import type { McpServer, McpTransport } from "../types";
import {
  Search,
  Terminal,
  Globe,
  Radio,
  ShieldCheck,
  KeyRound,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/shared/lib/utils";
import { brandLogoMap } from "./brand-logos";
import { useDebouncedValue } from "@/shared/hooks/use-debounced-value";
import { EmptyState } from "@/shared/components/ui/empty-state";

const pill = "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ring-1";

const transportMeta: Record<
  McpTransport,
  { label: string; icon: LucideIcon; cls: string }
> = {
  http: { label: "Streamable HTTP", icon: Globe, cls: "bg-emerald-500/15 text-emerald-300 ring-emerald-500/25" },
  stdio: { label: "stdio", icon: Terminal, cls: "bg-sky-500/15 text-sky-300 ring-sky-500/25" },
  sse: { label: "SSE (legacy)", icon: Radio, cls: "bg-amber-500/15 text-amber-300 ring-amber-500/25" },
};

const authMeta = {
  oauth: { label: "OAuth", icon: ShieldCheck, cls: "text-violet-300" },
  bearer: { label: "Bearer", icon: KeyRound, cls: "text-sky-300" },
  none: { label: "No auth", icon: ShieldCheck, cls: "text-muted-foreground" },
} as const;

const transportFilters = [
  { key: "all", label: "All" },
  { key: "http", label: "HTTP" },
  { key: "stdio", label: "stdio" },
  { key: "sse", label: "SSE" },
] as const;

/* Full-color official logos (gilbarbara/logos via jsDelivr), with the inline
   SVGs kept as a fallback so a card still renders if the CDN is blocked. */
const MCP_CDN = "https://cdn.jsdelivr.net/gh/gilbarbara/logos/logos/";
// Only the marks whose inline versions didn't read as the real logo — the rest
// keep their (good) inline SVGs below.
const mcpLogoSlug: Record<string, string> = {
  postgres: "postgresql",
  sentry: "sentry-icon",
};

const whiteTile =
  "flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white shadow-[0_6px_18px_rgba(0,0,0,0.18)] ring-1 ring-black/5";

function McpLogo({
  id,
  name,
  fallbackIcon: Fallback,
}: {
  id: string;
  name: string;
  fallbackIcon: LucideIcon;
}) {
  const slug = mcpLogoSlug[id];
  const Inline = brandLogoMap[id];
  const [errored, setErrored] = useState(false);

  // Real full-color logo from the CDN.
  if (slug && !errored) {
    return (
      <div className={whiteTile}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={`${MCP_CDN}${slug}.svg`}
          alt={`${name} logo`}
          width={24}
          height={24}
          loading="lazy"
          onError={() => setErrored(true)}
        />
      </div>
    );
  }

  // Inline SVG fallback (covers custom Filesystem / Memory icons too).
  if (Inline) {
    return (
      <div className={whiteTile}>
        <Inline />
      </div>
    );
  }

  return (
    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-foreground/[0.06] ring-1 ring-foreground/10">
      <Fallback className="h-5 w-5 text-primary" />
    </div>
  );
}


export function McpServersPanel() {
  const servers: McpServer[] = mcpServers;
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebouncedValue(search);
  const [transport, setTransport] = useState<string>("all");

  const filtered = useMemo(
    () =>
      servers.filter((s) => {
        if (transport !== "all" && s.transport !== transport) return false;
        const q = debouncedSearch.trim().toLowerCase();
        if (!q) return true;
        return (
          s.name.toLowerCase().includes(q) ||
          s.description.toLowerCase().includes(q) ||
          s.endpoint.toLowerCase().includes(q)
        );
      }),
    [servers, debouncedSearch, transport]
  );


  return (
    <div className="flex flex-col gap-5">
      <p className="rounded-2xl border border-border/60 bg-foreground/[0.03] px-4 py-3 text-sm text-muted-foreground">
        These are MCP servers Nova will be able to use. None is connected yet: connecting MCP servers is coming soon.
      </p>

      {/* Toolbar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search MCP servers..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-11 rounded-full border-foreground/10 bg-foreground/[0.05] pl-10"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          {transportFilters.map((f) => {
            const active = transport === f.key;
            return (
              <button
                key={f.key}
                type="button"
                onClick={() => setTransport(f.key)}
                className={cn(
                  "rounded-full px-3.5 py-1.5 text-xs font-medium ring-1 transition-colors",
                  active
                    ? "bg-primary text-primary-foreground ring-primary/40"
                    : "bg-foreground/[0.05] text-muted-foreground ring-foreground/10 hover:text-foreground"
                )}
              >
                {f.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Grid */}
      {filtered.length === 0 ? (
        <EmptyState icon={Search} title="No MCP servers match" description="Try another search or transport."
          action={{ label: "Clear filters", onClick: () => { setSearch(""); setTransport("all"); } }} />
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {filtered.map((s) => {
            const t = transportMeta[s.transport];
            const TransportIcon = t.icon;
            const auth = authMeta[s.auth];
            const isConnected = s.status === "connected";

            return (
              <div
                key={s.id}
                className="neon-panel group flex flex-col gap-4 rounded-3xl p-5 transition-transform duration-200 hover:-translate-y-0.5"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <McpLogo id={s.id} name={s.name} fallbackIcon={TransportIcon} />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold">{s.name}</p>
                      <span className={cn("mt-1 inline-flex items-center gap-1 text-xs", auth.cls)}>
                        <auth.icon className="h-3 w-3" />
                        {auth.label}
                      </span>
                    </div>
                  </div>
                  <span className={cn(pill, t.cls)}>
                    <TransportIcon className="h-3 w-3" />
                    {t.label}
                  </span>
                </div>

                <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                  {s.description}
                </p>


                {/* Endpoint */}
                <p className="truncate rounded-lg bg-black/20 px-2.5 py-1.5 font-mono text-xs text-muted-foreground ring-1 ring-foreground/10">
                  {s.endpoint}
                </p>

                <div className="mt-auto flex items-center justify-between gap-3 border-t border-white/10 pt-4">
                  <span
                    className={cn(
                      "flex items-center gap-1.5 text-xs",
                      isConnected ? "text-emerald-300" : "text-muted-foreground"
                    )}
                  >
                    <span
                      className={cn(
                        "h-1.5 w-1.5 rounded-full",
                        isConnected ? "bg-emerald-400" : "bg-zinc-500"
                      )}
                    />
                    {isConnected ? "Connected" : "Not connected"}
                  </span>

                  <span className="rounded-lg border border-border px-3 py-1.5 text-xs text-muted-foreground">Coming soon</span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
