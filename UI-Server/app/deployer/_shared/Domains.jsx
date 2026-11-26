'use client';

// Custom domains for the selected project (Site Host engine, app/sitehost/domains.py):
//
//   Connect   add www.example.com / example.com → the exact DNS records to
//             create (TXT to prove ownership, CNAME / A / ALIAS to route),
//             copy buttons, live "Check DNS" (and re-checks every 30 s while
//             waiting), then the domain serves the production release.
//   Find      search a name across popular TLDs (live availability via RDAP),
//             compare registrars — live prices where they're published,
//             features, renewal policy — and buy on the registrar's own site,
//             then come back and connect it.
//   Go live   what the server needs for real visitors + automatic HTTPS
//             (public IP / CNAME target, Caddy on-demand TLS).

import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Check, CheckCircle2, Copy, ExternalLink, Globe, Loader2, Lock, RefreshCw, Search, ShoppingCart, Trash2, Unlock, X } from 'lucide-react';
import { api, timeAgo } from '@/lib/sitehost';
import { ConnectAccount, useAccounts } from './Accounts';
import u from './domains.module.css';
import { DotGridLines } from '@/components/common/DotGridSkeleton';
import { confirmAction } from '@/components/kit/store';
import { friendlyError } from '@/lib/friendlyError';

const FEATURES = [
  ['whois_privacy', 'WHOIS privacy'],
  ['dns', 'Free DNS'],
  ['dnssec', 'DNSSEC'],
  ['email_forwarding', 'Email forwarding'],
  ['ssl', 'Free SSL'],
  ['url_forwarding', 'URL forwarding'],
];

function CopyBtn({ text }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className={u.copy}
      title="Copy"
      aria-label={`Copy ${text}`}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 1400);
        } catch {
          /* clipboard blocked */
        }
      }}
    >
      {done ? <Check size={12} /> : <Copy size={12} />}
    </button>
  );
}

function money(v) {
  const n = Number(v);
  return Number.isFinite(n) ? `$${n.toFixed(2)}` : null;
}

function AutoDns({ d, accounts, onDone }) {
  const [account, setAccount] = useState(accounts[0]?.id || '');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [err, setErr] = useState('');
  const run = async (replace = false) => {
    if (replace && !(await confirmAction({ title: `Replace the DNS records at ${d.hostname}?`, text: 'Only records at that exact name are changed.', confirmLabel: 'Replace records' }))) return;
    setBusy(true);
    setErr('');
    try {
      const res = await api.autoDns(d.id, account || accounts[0]?.id, replace);
      setResult(res);
      onDone?.(res.domain);
    } catch (error) {
      setErr(friendlyError(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className={u.auto}>
      <div className={u.autoRow}>
        <b>Set up DNS automatically</b>
        {accounts.length > 1 && (
          <select value={account} onChange={(e) => setAccount(e.target.value)} aria-label="Cloudflare account">
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label} {a.token_preview}
              </option>
            ))}
          </select>
        )}
        <button type="button" className={u.primary} onClick={() => run(false)} disabled={busy}>
          {busy ? <Loader2 size={14} className={u.spin} /> : 'Add records in Cloudflare'}
        </button>
      </div>
      <small className={u.sub}>Creates only the records above, at those exact names. Existing records with other values are reported, never overwritten without asking.</small>
      {result && (
        <ul className={u.autoResult}>
          {result.actions.map((x) => (
            <li key={`${x.type}-${x.name}`} data-action={x.action}>
              <code>{x.type}</code> {x.name} — {x.action === 'created' ? 'created' : x.action === 'exists' ? 'already set' : x.action === 'replaced' ? `replaced (was ${x.previous})` : `conflict: ${x.existing}`}
            </li>
          ))}
        </ul>
      )}
      {result?.conflicts > 0 && (
        <button type="button" className={u.ghost} onClick={() => run(true)} disabled={busy}>
          Replace the conflicting record{result.conflicts > 1 ? 's' : ''}
        </button>
      )}
      {err && (
        <p className={u.lastError} role="alert">
          <AlertTriangle size={12} aria-hidden="true" /> {err}
        </p>
      )}
    </div>
  );
}

function DomainCard({ d, caps, onCheck, onRemove, checking, cfAccounts, onCfAdded, onUpdated }) {
  const [confirming, setConfirming] = useState(false);
  const active = d.status === 'ACTIVE';
  return (
    <li className={u.domain} data-state={active ? (d.routing_ok ? 'live' : 'routing') : 'pending'}>
      <div className={u.domainHead}>
        <Globe size={15} aria-hidden="true" />
        <b className={u.host}>{d.hostname}</b>
        <span className={u.badge} data-state={active ? (d.routing_ok ? 'live' : 'routing') : 'pending'}>
          {active ? (d.routing_ok ? 'Connected' : 'Verified · waiting for routing') : 'Waiting for DNS'}
        </span>
        <span className={u.headActions}>
          {d.url && (
            <a href={d.url} target="_blank" rel="noopener noreferrer" className={u.iconBtn} title="Open" aria-label={`Open ${d.hostname}`}>
              <ExternalLink size={13} />
            </a>
          )}
          <button type="button" className={u.iconBtn} onClick={() => onCheck(d)} disabled={checking} title="Check DNS now" aria-label="Check DNS now">
            {checking ? <Loader2 size={13} className={u.spin} /> : <RefreshCw size={13} />}
          </button>
          {confirming ? (
            <span className={u.confirm}>
              Remove?
              <button type="button" onClick={() => onRemove(d)} className={u.danger}>
                Yes
              </button>
              <button type="button" onClick={() => setConfirming(false)}>
                No
              </button>
            </span>
          ) : (
            <button type="button" className={u.iconBtn} onClick={() => setConfirming(true)} title="Disconnect" aria-label={`Disconnect ${d.hostname}`}>
              <Trash2 size={13} />
            </button>
          )}
        </span>
      </div>

      <ol className={u.steps}>
        <li data-ok={d.ownership_ok ? 'true' : 'false'}>{d.ownership_ok ? <CheckCircle2 size={13} /> : <span className={u.num}>1</span>} Ownership (TXT)</li>
        <li data-ok={d.routing_ok ? 'true' : 'false'}>{d.routing_ok ? <CheckCircle2 size={13} /> : <span className={u.num}>2</span>} Points here ({d.apex ? 'A / ALIAS' : 'CNAME'})</li>
        <li data-ok={active && d.target_live ? 'true' : 'false'}>{active && d.target_live ? <CheckCircle2 size={13} /> : <span className={u.num}>3</span>} Serving production</li>
        <li data-ok={d.https ? 'true' : 'false'}>{d.https ? <Lock size={13} /> : <Unlock size={13} />} {d.https ? 'HTTPS automatic' : 'HTTPS not set up on this server'}</li>
      </ol>

      {!(d.ownership_ok && d.routing_ok) && (
        <>
          <p className={u.hint}>Add {d.records.length > 2 ? 'these records' : 'these two records'} where your domain’s DNS is managed (usually where you bought it):</p>
          <div className={u.tableWrap}>
            <table className={u.records}>
              <thead>
                <tr>
                  <th>Type</th>
                  <th>Name / Host</th>
                  <th>Value</th>
                  <th aria-label="Status" />
                </tr>
              </thead>
              <tbody>
                {d.records.map((r) => (
                  <tr key={`${r.type}-${r.name}`} data-optional={r.optional ? 'true' : undefined}>
                    <td>
                      <code>{r.type}</code>
                    </td>
                    <td>
                      <code>{r.name}</code> <CopyBtn text={r.name} />
                      {r.type === 'TXT' && <small className={u.sub}>Some providers want just “{r.name.replace(`.${d.hostname}`, '').replace(d.hostname, '@')}”</small>}
                    </td>
                    <td>
                      <code>{r.value}</code> <CopyBtn text={r.value} />
                      {r.note && <small className={u.sub}>{r.note}</small>}
                    </td>
                    <td>{r.ok ? <CheckCircle2 size={14} className={u.okIcon} aria-label="Found" /> : <span className={u.waiting}>waiting</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {cfAccounts?.length ? (
            <AutoDns d={d} accounts={cfAccounts} onDone={onUpdated} />
          ) : (
            <div className={u.autoRow}>
              <small className={u.sub}>DNS at Cloudflare? Connect it and the records are added for you.</small>
              <ConnectAccount provider="cloudflare" onAdded={onCfAdded} />
            </div>
          )}
          {caps?.domains?.registrars?.length > 0 && (
            <p className={u.where}>
              DNS settings at:{' '}
              {caps.domains.registrars.map((r, i) => (
                <span key={r.id}>
                  {i > 0 && ' · '}
                  <a href={r.dns_url} target="_blank" rel="noopener noreferrer">
                    {r.name.replace(' Registrar', '').replace(' Domains', '')}
                  </a>
                </span>
              ))}
            </p>
          )}
        </>
      )}
      {d.last_error && (
        <p className={u.lastError}>
          <AlertTriangle size={12} aria-hidden="true" /> {d.last_error}
          {d.last_checked_at && <small> · checked {timeAgo(d.last_checked_at)}</small>}
        </p>
      )}
      {!d.target_live && <p className={u.lastError}>This project has nothing live in {d.env} — deploy it to {d.env} to serve the domain.</p>}
    </li>
  );
}

function Finder({ onConnect }) {
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [data, setData] = useState(null);
  const [pick, setPick] = useState(null);

  const run = async (e) => {
    e?.preventDefault();
    if (!q.trim()) return;
    setBusy(true);
    setErr('');
    setPick(null);
    try {
      const res = await api.searchDomains(q.trim());
      setData(res);
      setPick(res.results.find((r) => r.available) || res.results[0] || null);
    } catch (error) {
      setErr(friendlyError(error));
    } finally {
      setBusy(false);
    }
  };

  const priceFor = (reg, r) => {
    const p = r?.prices?.[reg.id];
    if (!p) return null;
    return { first: money(p.registration), renew: money(p.renewal) };
  };

  return (
    <section className={u.finder} aria-label="Find a domain">
      <form className={u.searchRow} onSubmit={run}>
        <Search size={15} aria-hidden="true" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search a name, e.g. myshop or myshop.io" aria-label="Domain name to search" maxLength={80} spellCheck={false} />
        <button type="submit" className={u.primary} disabled={busy || !q.trim()}>
          {busy ? <Loader2 size={14} className={u.spin} /> : 'Search'}
        </button>
      </form>
      {err && (
        <p className={u.lastError}>
          <AlertTriangle size={12} aria-hidden="true" /> {err}
        </p>
      )}

      {data && (
        <>
          <ul className={u.results}>
            {data.results.map((r) => {
              const p = r.prices?.porkbun;
              return (
                <li key={r.domain}>
                  <button type="button" className={u.result} aria-pressed={pick?.domain === r.domain} onClick={() => setPick(r)}>
                    <b>{r.domain}</b>
                    <span className={u.avail} data-state={r.available === true ? 'yes' : r.available === false ? 'no' : 'unknown'}>
                      {r.available === true ? 'Available' : r.available === false ? 'Taken' : 'Unknown'}
                    </span>
                    {p && r.available !== false && <small>from {money(p.registration)}</small>}
                  </button>
                </li>
              );
            })}
          </ul>

          {pick && (
            <div className={u.compare}>
              <div className={u.compareHead}>
                <div>
                  <b>{pick.domain}</b>
                  <small>
                    {pick.available === true
                      ? 'Looks available — registrars confirm at checkout.'
                      : pick.available === false
                        ? 'Already registered. If it’s yours, connect it below; otherwise try another name.'
                        : 'Couldn’t confirm availability for this ending — the registrar’s search will tell you.'}
                  </small>
                </div>
                {pick.available === false && (
                  <button type="button" className={u.ghost} onClick={() => onConnect(pick.domain)}>
                    It’s mine — connect it
                  </button>
                )}
              </div>
              <div className={u.tableWrap}>
                <table className={u.compareTable}>
                  <thead>
                    <tr>
                      <th>Registrar</th>
                      <th>1st year</th>
                      <th>Renewal</th>
                      {FEATURES.map(([k, label]) => (
                        <th key={k}>{label}</th>
                      ))}
                      <th aria-label="Buy" />
                    </tr>
                  </thead>
                  <tbody>
                    {data.registrars.map((reg) => {
                      const price = priceFor(reg, pick);
                      return (
                        <tr key={reg.id}>
                          <td>
                            <b>{reg.name}</b>
                            <small className={u.sub}>{reg.pricing}</small>
                            <small className={u.sub}>{reg.notes}</small>
                          </td>
                          <td>{price?.first ? <span className={u.live}>{price.first}</span> : <span className={u.dim}>on site</span>}</td>
                          <td>{price?.renew ? <span className={u.live}>{price.renew}</span> : <span className={u.dim}>on site</span>}</td>
                          {FEATURES.map(([k]) => (
                            <td key={k} className={u.feat}>
                              {reg.features[k] ? <Check size={14} className={u.okIcon} aria-label="Yes" /> : <X size={13} className={u.noIcon} aria-label="No / paid" />}
                            </td>
                          ))}
                          <td>
                            <a className={u.buy} href={reg.search_url.replace('{domain}', encodeURIComponent(pick.domain))} target="_blank" rel="noopener noreferrer">
                              <ShoppingCart size={13} /> {pick.available === false ? 'View' : 'Buy'}
                            </a>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className={u.footnote}>
                Live prices: {data.live_prices?.porkbun ? `Porkbun (USD, updated ${timeAgo(data.live_prices.porkbun.fetched_at)})` : 'not reachable right now'}. Other registrars don’t publish prices without an account — their checkout shows the real price, taxes and promos. Features as of 2026; registrars change offers.
                Availability: {data.sources.availability}.
              </p>
              {pick.available !== false && (
                <div className={u.afterBuy}>
                  <span>Bought it? Connect it to this project’s production site:</span>
                  <button type="button" className={u.primary} onClick={() => onConnect(pick.domain)}>
                    Connect {pick.domain}
                  </button>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}

export default function DomainsPanel({ projectId, caps, productionLive, embedded = false }) {
  const { accounts, reload: reloadAccounts } = useAccounts();
  const cfAccounts = accounts.filter((a) => a.provider === 'cloudflare');
  const [domains, setDomains] = useState([]);
  const [loading, setLoading] = useState(true);
  const [host, setHost] = useState('');
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState('');
  const [takeover, setTakeover] = useState(null); // TXT record proving a domain held by another account is yours
  const [checking, setChecking] = useState({});
  const [tab, setTab] = useState('connect');
  const [guide, setGuide] = useState(false);
  const dcaps = caps?.domains;

  const load = useCallback(async () => {
    if (!projectId) return;
    try {
      const res = await api.domains(projectId);
      setDomains(res.domains);
      setError('');
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    const t = setTimeout(() => {
      setLoading(true);
      setDomains([]);
      load();
    }, 0);
    return () => clearTimeout(t);
  }, [load]);

  const check = useCallback(async (d) => {
    setChecking((c) => ({ ...c, [d.id]: true }));
    try {
      const next = await api.checkDomain(d.id);
      setDomains((list) => list.map((x) => (x.id === d.id ? next : x)));
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setChecking((c) => ({ ...c, [d.id]: false }));
    }
  }, []);

  // While something is waiting for DNS, look again every 30 s.
  const waiting = domains.filter((d) => !(d.ownership_ok && d.routing_ok));
  const waitingKey = waiting.map((d) => d.id).join(',');
  useEffect(() => {
    if (!waitingKey) return undefined;
    const timer = setInterval(() => {
      for (const id of waitingKey.split(',')) check({ id });
    }, 30000);
    return () => clearInterval(timer);
  }, [waitingKey, check]);

  const connect = async (e, name) => {
    e?.preventDefault();
    const value = (name ?? host).trim();
    if (!value) return;
    setAdding(true);
    setError('');
    setTakeover(null);
    try {
      const d = await api.addDomain(projectId, value, 'production');
      setDomains((list) => (list.some((x) => x.id === d.id) ? list : [...list, d]));
      setHost('');
      setTab('connect');
    } catch (err) {
      setError(friendlyError(err));
      if (err.extra?.takeover) setTakeover({ host: value, ...err.extra.takeover });
    } finally {
      setAdding(false);
    }
  };

  const remove = async (d) => {
    if (!(await confirmAction({ title: `Remove ${d.hostname}?`, text: 'It stops pointing at this project. DNS records at your registrar aren’t changed.', confirmLabel: 'Remove domain' }))) return;
    // gone at once; put back if the server says no
    let before = null;
    setDomains((list) => {
      before = list;
      return list.filter((x) => x.id !== d.id);
    });
    try {
      await api.removeDomain(d.id);
    } catch (err) {
      if (before) setDomains(before);
      setError(friendlyError(err));
    }
  };

  const suggestWww = host.trim() && !host.trim().toLowerCase().startsWith('www.') && host.split('.').length === 2;

  return (
    <section className={embedded ? u.embedded : u.panel} aria-labelledby="domains-title">
      <header className={u.head}>
        <div>
          <h2 id="domains-title">
            <Globe size={17} aria-hidden="true" /> Custom domains
          </h2>
          <p>Put your production site on your own domain — or find and buy one.</p>
        </div>
        <div className={u.tabs} role="tablist">
          <button type="button" role="tab" aria-selected={tab === 'connect'} onClick={() => setTab('connect')}>
            Connect a domain
          </button>
          <button type="button" role="tab" aria-selected={tab === 'find'} onClick={() => setTab('find')}>
            <Search size={13} /> Find a domain
          </button>
        </div>
      </header>

      {dcaps && !dcaps.internet_reachable && (
        <div className={u.note}>
          <AlertTriangle size={14} aria-hidden="true" />
          <span>
            This server runs on <code>localhost</code>, so the internet can’t reach it yet. You can add and verify domains now; visitors arrive once the platform runs on a public server.{' '}
            <button type="button" className={u.link} onClick={() => setGuide((g) => !g)}>
              {guide ? 'Hide' : 'How to go live'}
            </button>
          </span>
        </div>
      )}
      {guide && (
        <div className={u.guide}>
          <ol>
            <li>
              Run the API server on a machine with a public IP, and set in its <code>.env</code>:
              <pre>{`SITEHOST_PUBLIC_IP=<your server's IP>
SITEHOST_SITES_DOMAIN=<a domain for site addresses, e.g. aakaarsites.app>
SITEHOST_SITES_SCHEME=https
SITEHOST_SITES_PORT=
SITEHOST_TLS=on-demand`}</pre>
            </li>
            <li>
              Put Caddy in front for automatic HTTPS (free Let’s Encrypt certificates, issued only for verified domains):
              <pre>{`{
  on_demand_tls {
    ask http://127.0.0.1:8000/api/v1/app/sitehost/domains/tls-ask
  }
}
https:// {
  tls {
    on_demand
  }
  reverse_proxy 127.0.0.1:8000
}`}</pre>
            </li>
            <li>Open ports 80 and 443, restart the API server, then connect your domain here and add the DNS records shown.</li>
            <li>To try it locally first: add <code>127.0.0.1 www.yourdomain.com</code> to your hosts file and open the domain on port 8000.</li>
          </ol>
        </div>
      )}

      {tab === 'connect' ? (
        <>
          {!productionLive && <p className={u.hint}>Deploy this project to production first — a domain shows your production site.</p>}
          <form className={u.searchRow} onSubmit={connect}>
            <Globe size={15} aria-hidden="true" />
            <input value={host} onChange={(e) => setHost(e.target.value)} placeholder="www.yourdomain.com" aria-label="Your domain" maxLength={253} spellCheck={false} disabled={!productionLive} />
            <button type="submit" className={u.primary} disabled={adding || !host.trim() || !productionLive}>
              {adding ? <Loader2 size={14} className={u.spin} /> : 'Connect'}
            </button>
          </form>
          {suggestWww && <p className={u.sub}>Tip: connect both {host.trim()} and www.{host.trim()} so either works.</p>}
          {error && (
            <p className={u.lastError} role="alert">
              <AlertTriangle size={12} aria-hidden="true" /> {error}
            </p>
          )}
          {takeover && (
            <table className={u.records} aria-label={`Record proving ${takeover.host} is yours`}>
              <thead>
                <tr><th>Type</th><th>Name</th><th>Value</th></tr>
              </thead>
              <tbody>
                <tr><td>{takeover.type}</td><td><code>{takeover.name}</code></td><td><code>{takeover.value}</code></td></tr>
              </tbody>
            </table>
          )}
          {loading ? (
            <DotGridLines lines={2} label="Loading domains…" />
          ) : domains.length ? (
            <ul className={u.domainList}>
              {domains.map((d) => (
                <DomainCard
                  key={d.id}
                  d={d}
                  caps={caps}
                  onCheck={check}
                  onRemove={remove}
                  checking={!!checking[d.id]}
                  cfAccounts={cfAccounts}
                  onCfAdded={reloadAccounts}
                  onUpdated={(next) => setDomains((list) => list.map((x) => (x.id === next.id ? next : x)))}
                />
              ))}
            </ul>
          ) : (
            <p className={u.hint}>No domains yet. Don’t have one? Use “Find a domain” to compare registrars and buy one.</p>
          )}
        </>
      ) : (
        <Finder
          onConnect={(name) => {
            setTab('connect');
            setHost(name);
            if (productionLive) connect(null, name);
          }}
        />
      )}
    </section>
  );
}
