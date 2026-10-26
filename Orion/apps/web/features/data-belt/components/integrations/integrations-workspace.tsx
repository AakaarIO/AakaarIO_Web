"use client";

/**
 * APIs & Integrations — what can read and write this workspace, and how.
 * Connections show only verified state (a HubSpot connection is "connected"
 * only after HubSpot answered an authenticated call). Secrets — API keys and
 * webhook signing secrets — are shown exactly once, at creation. The API
 * reference is read live from each service's OpenAPI document.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { BookOpen, Check, Copy, KeyRound, Link2, Loader2, Pause, Play, Plug, Plus, Send, Trash2, Webhook } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { cn } from "@/shared/lib/utils";
import { CRM_API_URL, DATABELT_API_URL } from "@/shared/lib/api-client";
import {
  checkHubspot, createApiKey, createWebhook, deleteWebhook, disconnectHubspot, fetchApiKeys, fetchIntegrations, fetchWebhooks, finishHubspot,
  revokeApiKey, setWebhookActive, startHubspot, testWebhook, type ApiKeyScope,
} from "../../api";
import { dataBeltHref } from "../../constants/sections";
import { BeltPageFrame } from "../belt-page-frame";
import { ConfirmTyped, ErrorNote, Measured, Pill, Stat, Tabs, Unavailable, ago, field, label, when } from "../platform-ui";

const keys = { cat: ["data-belt", "integrations"] as const, apiKeys: ["data-belt", "api-keys"] as const, hooks: ["data-belt", "webhooks"] as const };

function Secret({ title, value, onDone }: { title: string; value: string; onDone: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-amber-400/40 bg-amber-400/5 p-3" role="alert">
      <p className="text-[12px] font-semibold text-amber-200">{title}</p>
      <p className="text-[10.5px] text-muted-foreground">Copy it now — it is never shown again. Store it in your secret manager, not in code.</p>
      <div className="flex gap-2">
        <code className="min-w-0 flex-1 truncate rounded bg-black/30 px-2 py-1.5 font-mono text-[11px] text-foreground">{value}</code>
        <button type="button" onClick={async () => { await navigator.clipboard.writeText(value); setCopied(true); }}
          className="flex items-center gap-1 rounded-md border border-border px-2 text-[11px]">{copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />} {copied ? "Copied" : "Copy"}</button>
        <button type="button" onClick={onDone} className="rounded-md px-2 text-[11px] text-muted-foreground hover:text-foreground">Done</button>
      </div>
    </div>
  );
}

function Connections() {
  const qc = useQueryClient();
  const router = useRouter();
  const params = useSearchParams();
  const cat = useQuery({ queryKey: keys.cat, queryFn: fetchIntegrations });
  const redirect = typeof window !== "undefined" ? `${window.location.origin}${dataBeltHref("apis-integrations")}?oauth=hubspot` : "";
  const start = useMutation({ mutationFn: () => startHubspot(redirect), onSuccess: (r) => { window.location.href = r.authorization_url; },
    onError: (e: Error) => toast.error("Can't start HubSpot sign-in", { description: e.message }) });
  const finished = useRef(false);
  const finish = useMutation({
    mutationFn: (p: { code: string; state: string }) => finishHubspot({ ...p, redirect_uri: redirect }),
    onSuccess: () => { toast.success("HubSpot connected and verified"); qc.invalidateQueries({ queryKey: keys.cat }); router.replace(dataBeltHref("apis-integrations")); },
    onError: (e: Error) => { toast.error("HubSpot wasn't connected", { description: e.message }); router.replace(dataBeltHref("apis-integrations")); },
  });
  useEffect(() => {
    const code = params.get("code"), state = params.get("state");
    if (params.get("oauth") === "hubspot" && code && state && !finished.current) { finished.current = true; finish.mutate({ code, state }); }
  }, [params]); // eslint-disable-line react-hooks/exhaustive-deps
  const check = useMutation({ mutationFn: checkHubspot, onSuccess: (r) => { r.connection.last_check_ok ? toast.success("HubSpot answered — connection verified") : toast.error("HubSpot check failed", { description: r.connection.last_error ?? "" }); qc.invalidateQueries({ queryKey: keys.cat }); },
    onError: (e: Error) => toast.error("Check failed", { description: e.message }) });
  const [disconnecting, setDisconnecting] = useState(false);
  const disc = useMutation({ mutationFn: disconnectHubspot, onSuccess: () => { toast.success("HubSpot disconnected"); setDisconnecting(false); qc.invalidateQueries({ queryKey: keys.cat }); } });
  if (cat.isPending) return <p className="text-[11px] text-muted-foreground">Loading connections…</p>;
  if (cat.isError) return <ErrorNote error={cat.error} />;
  const c = cat.data;
  const hub = c.providers[0];
  return (
    <div className="flex flex-col gap-3">
      <div className="flex justify-end"><Measured at={c.checked_at} onRefresh={() => cat.refetch()} busy={cat.isFetching} /></div>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <Stat title="Connected apps" value={c.providers.filter((p) => p.connection?.status === "connected").length} note={`of ${c.providers.length} supported`} />
        <Stat title="Data sources" value={c.connectors.reduce((n, x) => n + x.sources, 0)} note={`${c.connectors.reduce((n, x) => n + x.failing, 0)} failing their last test`} tone={c.connectors.some((x) => x.failing) ? "bad" : undefined} />
        <Stat title="Webhooks" value={c.webhooks.subscriptions} note={`${c.webhooks.active} active · ${c.webhooks.failing_tests} failing test`} tone={c.webhooks.failing_tests ? "warn" : undefined} />
        <Stat title="API keys" value={c.api_keys.active} note="active" />
      </div>
      <section className="orion-panel flex flex-col gap-2 p-3" aria-label="HubSpot">
        <div className="flex flex-wrap items-center gap-2">
          <Plug className="h-4 w-4 text-primary" /><span className="text-[13px] font-semibold text-foreground">{hub.name}</span>
          <Pill status={hub.connection?.status ?? (hub.configured ? "unknown" : "unconfigured")}>{hub.connection?.status ?? (hub.configured ? "not connected" : "not available")}</Pill>
          <a href={hub.docs} target="_blank" rel="noreferrer" className="ml-auto text-[10.5px] text-primary hover:underline">HubSpot OAuth docs</a>
        </div>
        <p className="text-[11px] text-muted-foreground">Reads contacts and deals ({hub.scopes.join(", ")}). Tokens are stored encrypted on the server and never sent to the browser.</p>
        {!hub.configured ? <Unavailable>This server has no HubSpot app configured (ORION_HUBSPOT_CLIENT_ID / _SECRET). An administrator registers the app with HubSpot first.</Unavailable>
          : hub.connection ? (
            <div className="flex flex-wrap items-center gap-3 text-[11px]">
              <span>Account <b className="font-mono">{hub.connection.external_account ?? "—"}</b></span>
              <span className="text-muted-foreground">connected {when(hub.connection.connected_at)}</span>
              <span className={hub.connection.last_check_ok ? "text-emerald-300" : "text-red-300"}>last check {ago(hub.connection.last_check_at)}{hub.connection.last_error ? ` — ${hub.connection.last_error}` : ""}</span>
              <button type="button" onClick={() => check.mutate()} disabled={check.isPending} className="ml-auto flex h-7 items-center gap-1 rounded-md border border-border px-2">{check.isPending ? <Loader2 className="h-3 w-3 animate-spin" /> : null} Check now</button>
              <button type="button" onClick={() => setDisconnecting(true)} className="flex h-7 items-center rounded-md border border-red-400/30 px-2 text-red-200">Disconnect</button>
            </div>
          ) : (
            <button type="button" onClick={() => start.mutate()} disabled={start.isPending || finish.isPending} className="orion-add-widget flex h-8 w-fit items-center gap-1.5 rounded-lg px-3 text-[12px] font-semibold disabled:opacity-60">
              {start.isPending || finish.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Link2 className="h-3.5 w-3.5" />} Connect HubSpot
            </button>
          )}
      </section>
      <section className="orion-panel flex flex-col gap-2 p-3" aria-label="Data source connectors">
        <span className={label}>Data source connectors</span>
        <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {c.connectors.map((x) => (
            <li key={x.type} className="flex items-center gap-2 rounded-md border border-border px-2.5 py-1.5 text-[11px]">
              <span className="font-mono font-semibold text-foreground">{x.type}</span>
              <span className="text-muted-foreground">{x.sources} source{x.sources === 1 ? "" : "s"}{x.last_test_at ? ` · tested ${ago(x.last_test_at)}` : ""}</span>
              {x.failing ? <Pill status="failed">{x.failing} failing</Pill> : x.sources ? <Pill status="ok" /> : null}
            </li>
          ))}
        </ul>
        <Link href={dataBeltHref("data-sources")} className="w-fit text-[11px] text-primary hover:underline">Manage data sources →</Link>
      </section>
      <ConfirmTyped open={disconnecting} title="Disconnect HubSpot?" phrase="hubspot" action="Disconnect" busy={disc.isPending}
        body="The stored tokens are deleted. Anything that reads HubSpot through ORION stops until it's connected again." onConfirm={() => disc.mutate()} onClose={() => setDisconnecting(false)} />
    </div>
  );
}

function ApiKeys() {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: keys.apiKeys, queryFn: fetchApiKeys });
  const [name, setName] = useState("");
  const [scope, setScope] = useState<ApiKeyScope>("READ");
  const [rate, setRate] = useState(60);
  const [secret, setSecret] = useState<string | null>(null);
  const [revoking, setRevoking] = useState<{ id: string; name: string } | null>(null);
  const create = useMutation({ mutationFn: () => createApiKey({ name: name.trim(), scope, rate_limit_per_minute: rate }),
    onSuccess: (r) => { setSecret(r.plaintext_key); setName(""); qc.invalidateQueries({ queryKey: keys.apiKeys }); qc.invalidateQueries({ queryKey: keys.cat }); },
    onError: (e: Error) => toast.error("Key not created", { description: e.message }) });
  const revoke = useMutation({ mutationFn: (id: string) => revokeApiKey(id),
    onSuccess: () => { toast.success("Key revoked — it stops working immediately"); setRevoking(null); qc.invalidateQueries({ queryKey: keys.apiKeys }); qc.invalidateQueries({ queryKey: keys.cat }); } });
  return (
    <div className="flex flex-col gap-3">
      {secret ? <Secret title="Your new API key" value={secret} onDone={() => setSecret(null)} /> : null}
      <form className="orion-panel grid gap-2 p-3 sm:grid-cols-[1fr_140px_140px_auto] sm:items-end" onSubmit={(e) => { e.preventDefault(); if (name.trim()) create.mutate(); }}>
        <label className="flex flex-col gap-1"><span className={label}>Name</span><input value={name} onChange={(e) => setName(e.target.value)} className={field} placeholder="reporting-service" /></label>
        <label className="flex flex-col gap-1"><span className={label}>Scope</span><select value={scope} onChange={(e) => setScope(e.target.value as ApiKeyScope)} className={field}>
          {(["READ", "WRITE", "DELETE", "ADMIN"] as const).map((s) => <option key={s}>{s}</option>)}</select></label>
        <label className="flex flex-col gap-1"><span className={label}>Requests / min</span><input type="number" min={1} max={10000} value={rate} onChange={(e) => setRate(Number(e.target.value))} className={field} /></label>
        <button type="submit" disabled={!name.trim() || create.isPending} className="orion-add-widget flex h-8 items-center gap-1.5 rounded-lg px-3 text-[12px] font-semibold disabled:opacity-50">
          {create.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />} Create key
        </button>
      </form>
      {list.isPending ? <p className="text-[11px] text-muted-foreground">Loading keys…</p> : list.isError ? <ErrorNote error={list.error} /> :
        list.data.length === 0 ? <Unavailable>No API keys. Keys authenticate machine callers (MCP clients, scripts) with the X-API-Key header.</Unavailable> : (
          <div className="orion-panel overflow-x-auto">
            <table className="w-full text-left text-[11px]">
              <thead><tr className="text-[9px] uppercase tracking-wider text-muted-foreground">{["Name", "Key", "Scope", "Limit", "Last used", "Status", ""].map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr></thead>
              <tbody>{list.data.map((k) => (
                <tr key={k.id} className="border-t border-border">
                  <td className="px-3 py-1.5 text-foreground">{k.name}</td><td className="px-3 py-1.5 font-mono">{k.key_prefix}…</td><td className="px-3 py-1.5">{k.scope}</td>
                  <td className="px-3 py-1.5">{k.rate_limit_per_minute}/min</td><td className="px-3 py-1.5 text-muted-foreground">{ago(k.last_used_at)}</td>
                  <td className="px-3 py-1.5">{k.is_active ? <Pill status="ok">active</Pill> : <Pill status="unknown">revoked</Pill>}</td>
                  <td className="px-3 py-1.5 text-right">{k.is_active ? <button type="button" onClick={() => setRevoking({ id: k.id, name: k.name })} className="text-red-300 hover:underline">Revoke</button> : null}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      <ConfirmTyped open={!!revoking} title={`Revoke ${revoking?.name}?`} phrase={revoking?.name ?? ""} action="Revoke key" busy={revoke.isPending}
        body="Anything using this key gets 401 from the next request on." onConfirm={() => revoking && revoke.mutate(revoking.id)} onClose={() => setRevoking(null)} />
    </div>
  );
}

function Webhooks() {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: keys.hooks, queryFn: fetchWebhooks });
  const [url, setUrl] = useState("");
  const [events, setEvents] = useState("");
  const [secret, setSecret] = useState<string | null>(null);
  const [removing, setRemoving] = useState<{ id: string; url: string } | null>(null);
  const refresh = () => { qc.invalidateQueries({ queryKey: keys.hooks }); qc.invalidateQueries({ queryKey: keys.cat }); };
  const create = useMutation({ mutationFn: () => createWebhook({ url: url.trim(), event_types: events.split(",").map((e) => e.trim()).filter(Boolean) }),
    onSuccess: (r) => { setSecret(r.secret); setUrl(""); setEvents(""); refresh(); }, onError: (e: Error) => toast.error("Webhook not created", { description: e.message }) });
  const test = useMutation({ mutationFn: (id: string) => testWebhook(id),
    onSuccess: (r) => { r.ok ? toast.success(`Delivered and acknowledged in ${r.ms} ms`) : toast.error("Test delivery failed", { description: r.error ?? "" }); refresh(); } });
  const toggle = useMutation({ mutationFn: (p: { id: string; on: boolean }) => setWebhookActive(p.id, p.on), onSuccess: refresh });
  const remove = useMutation({ mutationFn: (id: string) => deleteWebhook(id), onSuccess: () => { setRemoving(null); refresh(); toast.success("Webhook deleted"); } });
  return (
    <div className="flex flex-col gap-3">
      {secret ? <Secret title="Signing secret for this webhook" value={secret} onDone={() => setSecret(null)} /> : null}
      <form className="orion-panel grid gap-2 p-3 sm:grid-cols-[1.4fr_1fr_auto] sm:items-end" onSubmit={(e) => { e.preventDefault(); if (url.trim()) create.mutate(); }}>
        <label className="flex flex-col gap-1"><span className={label}>Endpoint URL (https)</span><input value={url} onChange={(e) => setUrl(e.target.value)} className={field} placeholder="https://example.com/orion-events" /></label>
        <label className="flex flex-col gap-1"><span className={label}>Events (comma separated, empty = all)</span><input value={events} onChange={(e) => setEvents(e.target.value)} className={field} placeholder="deal.won, lead.created" /></label>
        <button type="submit" disabled={!url.trim() || create.isPending} className="orion-add-widget flex h-8 items-center gap-1.5 rounded-lg px-3 text-[12px] font-semibold disabled:opacity-50">
          {create.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />} Add webhook
        </button>
      </form>
      <p className="text-[10.5px] text-muted-foreground">Each delivery carries <span className="font-mono">X-Orion-Signature</span> = HMAC-SHA256 of <span className="font-mono">timestamp.body</span> with the signing secret, and <span className="font-mono">X-Orion-Timestamp</span> — verify both and reject old timestamps. Private and non-https addresses are refused.</p>
      {list.isPending ? <p className="text-[11px] text-muted-foreground">Loading webhooks…</p> : list.isError ? <ErrorNote error={list.error} /> :
        list.data.length === 0 ? <Unavailable>No webhooks yet.</Unavailable> : (
          <ul className="flex flex-col gap-2">
            {list.data.map((w) => (
              <li key={w.id} className="orion-panel flex flex-wrap items-center gap-2 p-3 text-[11px]">
                <Webhook className="h-3.5 w-3.5 text-primary" />
                <span className="min-w-0 max-w-[420px] truncate font-mono text-foreground" title={w.url}>{w.url}</span>
                {w.is_active ? <Pill status="ok">active</Pill> : <Pill status="unknown">paused</Pill>}
                <span className="text-muted-foreground">{w.event_types.length ? w.event_types.join(", ") : "all events"}</span>
                <span className={cn("text-[10.5px]", w.last_test ? (w.last_test.ok ? "text-emerald-300" : "text-red-300") : "text-muted-foreground")}>
                  {w.last_test ? `test ${w.last_test.ok ? "passed" : "failed"} ${ago(w.last_test.at)}${w.last_test.error ? ` — ${w.last_test.error}` : ""}` : "never tested"}
                </span>
                <span className="ml-auto flex gap-1.5">
                  <button type="button" onClick={() => test.mutate(w.id)} disabled={test.isPending} className="flex h-7 items-center gap-1 rounded-md border border-border px-2"><Send className="h-3 w-3" /> Send test</button>
                  <button type="button" onClick={() => toggle.mutate({ id: w.id, on: !w.is_active })} className="flex h-7 items-center gap-1 rounded-md border border-border px-2">
                    {w.is_active ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />} {w.is_active ? "Pause" : "Resume"}</button>
                  <button type="button" aria-label={`Delete webhook ${w.url}`} onClick={() => setRemoving({ id: w.id, url: w.url })} className="flex h-7 items-center rounded-md border border-red-400/30 px-2 text-red-200"><Trash2 className="h-3 w-3" /></button>
                </span>
              </li>
            ))}
          </ul>
        )}
      <ConfirmTyped open={!!removing} title="Delete this webhook?" phrase="delete" action="Delete webhook" busy={remove.isPending}
        body={<>Events stop going to <span className="font-mono">{removing?.url}</span>.</>} onConfirm={() => removing && remove.mutate(removing.id)} onClose={() => setRemoving(null)} />
    </div>
  );
}

type OpenApi = { info: { title: string; version: string }; paths: Record<string, Record<string, { summary?: string; tags?: string[]; parameters?: { name: string; in: string; required?: boolean }[]; requestBody?: unknown; responses?: Record<string, { description?: string }> }>> };

function Reference() {
  const [svc, setSvc] = useState<"databelt" | "crm">("databelt");
  const [filter, setFilter] = useState("");
  const base = svc === "databelt" ? DATABELT_API_URL : CRM_API_URL;
  const doc = useQuery({ queryKey: ["openapi", svc], queryFn: async () => {
    const r = await fetch(`${base}/openapi.json`, { cache: "no-store" });
    if (!r.ok) throw new Error(`${base}/openapi.json answered ${r.status}`);
    return (await r.json()) as OpenApi;
  } });
  const ops = useMemo(() => {
    const out: { method: string; path: string; summary: string; tag: string; params: string[]; body: boolean; codes: string[] }[] = [];
    for (const [path, methods] of Object.entries(doc.data?.paths ?? {})) {
      for (const [method, op] of Object.entries(methods)) {
        out.push({ method: method.toUpperCase(), path, summary: op.summary ?? "", tag: op.tags?.[0] ?? "other",
          params: (op.parameters ?? []).map((p) => `${p.name} (${p.in}${p.required ? ", required" : ""})`), body: !!op.requestBody, codes: Object.keys(op.responses ?? {}) });
      }
    }
    return out.filter((o) => !filter || `${o.path} ${o.summary} ${o.tag}`.toLowerCase().includes(filter.toLowerCase()));
  }, [doc.data, filter]);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <select value={svc} onChange={(e) => setSvc(e.target.value as "databelt" | "crm")} className={field} aria-label="Service">
          <option value="databelt">Data Belt API</option><option value="crm">CRM API</option></select>
        <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter endpoints" className={cn(field, "w-56")} aria-label="Filter endpoints" />
        {doc.data ? <span className="text-[10.5px] text-muted-foreground">{doc.data.info.title} {doc.data.info.version} · {ops.length} operations · <a className="text-primary hover:underline" href={`${base}/openapi.json`} target="_blank" rel="noreferrer">openapi.json</a></span> : null}
      </div>
      <p className="text-[10.5px] text-muted-foreground">Authenticate with <span className="font-mono">Authorization: Bearer &lt;token&gt;</span> (people) or <span className="font-mono">X-API-Key</span> (machines, where an endpoint accepts keys). Errors are <span className="font-mono">{"{\"detail\": …}"}</span> with the HTTP status; 429 means the rate limit was hit.</p>
      {doc.isPending ? <p className="text-[11px] text-muted-foreground">Reading the live OpenAPI document…</p> : doc.isError ? <ErrorNote error={doc.error} /> : (
        <div className="orion-panel overflow-x-auto">
          <table className="w-full text-left text-[11px]">
            <thead><tr className="text-[9px] uppercase tracking-wider text-muted-foreground">{["Method", "Path", "Purpose", "Parameters", "Responses"].map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr></thead>
            <tbody>{ops.map((o) => (
              <tr key={`${o.method} ${o.path}`} className="border-t border-border align-top">
                <td className="px-3 py-1.5 font-mono font-semibold text-primary">{o.method}</td><td className="px-3 py-1.5 font-mono text-foreground">{o.path}</td>
                <td className="px-3 py-1.5 text-muted-foreground">{o.summary || o.tag}</td>
                <td className="px-3 py-1.5 text-muted-foreground">{[...o.params, ...(o.body ? ["JSON body"] : [])].join(", ") || "—"}</td>
                <td className="px-3 py-1.5 font-mono text-muted-foreground">{o.codes.join(" ")}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}

const TABS = [{ id: "connections", label: "Connections", icon: Plug }, { id: "keys", label: "API keys", icon: KeyRound }, { id: "webhooks", label: "Webhooks", icon: Webhook }, { id: "reference", label: "API reference", icon: BookOpen }] as const;

export function IntegrationsWorkspace() {
  const params = useSearchParams();
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("connections");
  void params;
  return (
    <BeltPageFrame title="APIs & Integrations" subtitle="What reads and writes this workspace: connected apps, data source connectors, API keys, webhooks — and the API reference, read live from each service.">
      <Tabs tabs={[...TABS]} value={tab} onChange={setTab} label="Integration sections" />
      {tab === "connections" ? <Connections /> : tab === "keys" ? <ApiKeys /> : tab === "webhooks" ? <Webhooks /> : <Reference />}
    </BeltPageFrame>
  );
}

