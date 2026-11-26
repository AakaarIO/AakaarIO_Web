"use client";

import { useEffect, useState } from "react";
import { deploymentRequest as api } from "@/lib/deployer";
import s from "./deployments.module.css";
import { friendlyError } from '@/lib/friendlyError';

export default function DNSPanel({ appId, domains, encryption, action, confirm, busy }) {
  const [state, setState] = useState(null);
  const [zones, setZones] = useState([]);
  const [zone, setZone] = useState("");
  const [domain, setDomain] = useState("");
  const [error, setError] = useState("");
  const base = `/applications/${appId}/dns`;
  useEffect(() => {
    const controller = new AbortController();
    let timer;
    const poll = async () => {
      try {
        const value = await api(base, { signal: controller.signal });
        if (!controller.signal.aborted) { setState(value); setError(""); }
      } catch (e) { if (e.name !== "AbortError") setError(friendlyError(e)); }
      if (!controller.signal.aborted) timer = setTimeout(poll, 4000);
    };
    poll();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [base]);
  const refresh = async () => setState(await api(base));
  return <section className={s.card}>
    <h2>DNS provider</h2>
    <p>Connect Cloudflare with a token scoped to Zone Read and DNS Edit for your zone. Review every proposed change before authorizing it.</p>
    {error && <p role="alert">{error}</p>}
    {!state?.connected ? <form className={s.inlineForm} onSubmit={(event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const token = new FormData(form).get("token");
      action(async () => {
        const result = await api(`${base}/connection`, { method: "PUT", body: { provider: "cloudflare", token } });
        form.reset(); setZones(result.zones); await refresh();
      });
    }}>
      <label>Cloudflare API token<input type="password" name="token" required autoComplete="new-password" maxLength={1024} /></label>
      <button disabled={busy || !encryption}>Connect Cloudflare</button>
    </form> : <>
      <div className={s.actions}>
        <span className={s.status}>Cloudflare connected</span>
        <button disabled={busy} onClick={() => action(async () => setZones(await api(`${base}/zones`)))}>Discover zones</button>
        <button disabled={busy} onClick={() => confirm({ text: "Disconnect Cloudflare and delete its stored token? Existing DNS records remain unchanged.", run: async () => { await api(`${base}/connection`, { method: "DELETE" }); setZones([]); await refresh(); } })}>Disconnect</button>
      </div>
      <form className={s.inlineForm} onSubmit={(event) => {
        event.preventDefault();
        action(async () => { await api(`${base}/plans`, { method: "POST", body: { domain_id: domain, zone_id: zone } }); await refresh(); });
      }}>
        <label>Application domain<select required value={domain} onChange={(e) => setDomain(e.target.value)}><option value="">Choose domain</option>{domains.filter((d) => d.status !== "removing").map((d) => <option key={d.id} value={d.id}>{d.hostname}</option>)}</select></label>
        <label>Authoritative zone<select required value={zone} onChange={(e) => setZone(e.target.value)}><option value="">Choose zone</option>{zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}</select></label>
        <button disabled={busy || !domain || !zone}>Prepare DNS plan</button>
      </form>
    </>}
    {!encryption && <p>Configure credential encryption on the API and worker to connect a provider.</p>}
    <p className={s.muted}>Other providers: use the manual DNS records below. Apex domains and proxy mode are not supported by this ingress configuration.</p>
    {(state?.changes || []).map((change) => <article key={change.id} className={s.contextBlock}>
      <div className={s.actions}><strong>{change.zone_name}</strong><span className={s.status}>{change.status}</span></div>
      <p>{change.diagnostic}</p>
      <div className={s.tableWrap}><table><thead><tr><th>Action</th><th>Type</th><th>Name</th><th>Value</th></tr></thead><tbody>{change.records.map((r) => <tr key={`${r.name}-${r.type}`}><td>{r.action}</td><td>{r.type}</td><td>{r.name}</td><td><code>{r.value}</code></td></tr>)}</tbody></table></div>
      {change.status === "review" && <button className={s.primary} disabled={busy} onClick={() => confirm({ text: `Authorize these DNS changes in ${change.zone_name}? Only the listed missing records will be created. Plans expire after 10 minutes.`, run: async () => { await api(`${base}/plans/${change.id}/approve`, { method: "POST" }); await refresh(); } })}>Authorize DNS changes</button>}
    </article>)}
  </section>;
}
