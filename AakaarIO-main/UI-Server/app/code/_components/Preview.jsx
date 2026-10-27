'use client';

/**
 * Preview
 * ----------------------------------------
 * The running app at localhost:3000, rendered from the plan: its screens in
 * the sidebar (clickable), a dashboard with KPIs, chart and activity, a
 * table per record type with the planned columns, settings and sign-in.
 * Stops showing the app when the Frontend service is stopped.
 */

import { useMemo, useState } from 'react';
import { Power, RotateCw, Search } from 'lucide-react';
import styles from '../code.module.css';

const NAMES = ['Ava Thompson', 'Rohan Mehta', 'Lena Fischer', 'Marco Silva', 'Priya Nair', 'Tom Becker', 'Sara Kim'];
const COMPANIES = ['Northwind Labs', 'Globex Systems', 'Initech GmbH', 'Umbrella Co.', 'Hooli', 'Stark Retail', 'Wayne Logistics'];

export function fake(field, r) {
  const f = field.toLowerCase();
  if (f === 'name' || f.endsWith('name')) return NAMES[r % NAMES.length];
  if (f === 'email') return `${NAMES[r % NAMES.length].split(' ')[0].toLowerCase()}@${COMPANIES[r % COMPANIES.length].split(' ')[0].toLowerCase()}.com`;
  if (f === 'company' || f === 'domain') return COMPANIES[r % COMPANIES.length];
  if (f === 'status') return ['Active', 'Active', 'Trial', 'Active', 'Paused'][r % 5];
  if (f === 'stage') return ['Lead', 'Proposal', 'Negotiation', 'Won'][r % 4];
  if (/value|amount|price|total/.test(f)) return `$${(12400 - r * 1371).toLocaleString()}`;
  if (/at$|date/.test(f)) return ['Sep 28', 'Sep 26', 'Sep 21', 'Sep 18', 'Sep 12', 'Sep 9', 'Sep 2'][r % 7];
  if (f === 'type') return ['Call', 'Email', 'Meeting'][r % 3];
  if (f === 'title') return ['Renewal', 'Upsell', 'New deal', 'Onboarding'][r % 4] + ' · ' + COMPANIES[r % COMPANIES.length].split(' ')[0];
  if (f === 'rating') return '★★★★★'.slice(0, 5 - (r % 2));
  if (/stock|size|duration/.test(f)) return String(40 - r * 3);
  if (f === 'role') return ['Admin', 'Manager', 'Member'][r % 3];
  if (/id$/.test(f)) return NAMES[(r + 2) % NAMES.length].split(' ')[0];
  return '—';
}

const REVENUE = [18, 22, 20, 28, 26, 34, 32, 44, 48, 46, 58, 72];

function areaPath(values, w, h, pad = 4) {
  const max = Math.max(...values);
  const pts = values.map((v, i) => [(i / (values.length - 1)) * w, h - pad - (v / max) * (h - pad * 2)]);
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1];
    const [x1, y1] = pts[i];
    const cx = (x0 + x1) / 2;
    d += ` C${cx},${y0} ${cx},${y1} ${x1},${y1}`;
  }
  return { line: d, area: `${d} L${w},${h} L0,${h} Z` };
}

function Table({ entity, rows = 5 }) {
  const cols = entity.fields.filter((f) => !/^id$|Hash$/.test(f)).slice(0, 4);
  return (
    <table className={styles.table}>
      <thead>
        <tr>
          {cols.map((c) => (
            <th key={c}>{c.replace(/([A-Z])/g, ' $1')}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {Array.from({ length: rows }, (_, r) => (
          <tr key={r}>
            {cols.map((c, i) => {
              const v = fake(c, r);
              return (
                <td key={c} className={i === 0 ? styles.tdName : /^\$/.test(v) ? styles.tdValue : undefined}>
                  {c === 'status' || c === 'stage' ? <span className={`${styles.pill} ${/Trial|Paused|Lead/.test(v) ? styles.pillMuted : ''}`}>{v}</span> : v}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default function Preview({ plan, running, ready, onStart }) {
  const pages = plan.pages.filter((p) => p.path !== '/login');
  const [page, setPage] = useState(pages[0]?.name || 'Dashboard');
  const [reloads, setReloads] = useState(0);
  const entities = plan.dev.entities.filter((e) => e.name !== 'User');
  const chart = useMemo(() => areaPath(REVENUE, 340, 110), []);
  const current = pages.find((p) => p.name === page) || pages[0];
  const entity = entities.find((e) => e.name === current?.name);
  const url = `localhost:3000${current?.path || '/'}`;

  return (
    <div className={`${styles.browser} ${ready ? styles.browserReady : ''}`}>
      <div className={styles.browserBar}>
        <span className={styles.lights}>
          <i />
          <i />
          <i />
        </span>
        <span className={styles.url}>{url} · preview</span>
        <button type="button" className={styles.barBtn} onClick={() => setReloads((n) => n + 1)} aria-label="Reload preview" disabled={!running}>
          <RotateCw size={11} />
        </button>
      </div>

      {!running ? (
        <div className={styles.previewOff}>
          <Power size={18} />
          <p>The frontend service is stopped.</p>
          <button type="button" className={styles.smallBtn} onClick={onStart}>
            Start it
          </button>
        </div>
      ) : (
        <div className={styles.app} key={reloads} data-theme={plan.design.theme}>
          <div className={styles.appSide}>
            <p className={styles.appBrand}>
              <span className={styles.appLogo} />
              {plan.name}
            </p>
            {pages.slice(0, 7).map((p) => (
              <button key={p.name} type="button" className={`${styles.appNav} ${p.name === current?.name ? styles.appNavActive : ''}`} onClick={() => setPage(p.name)}>
                <span className={styles.appNavBox} />
                {p.name}
              </button>
            ))}
          </div>

          <div className={styles.appMain}>
            <div className={styles.appTop}>
              <p className={styles.appTitle}>{current?.name}</p>
              <span className={styles.appSearch}>
                <Search size={8} />
                Search…
              </span>
              <span className={styles.appBadge}>Signed in · Admin</span>
              <span className={styles.appAvatar} />
            </div>

            {current === pages[0] && (
              <>
                <div className={styles.kpis}>
                  {[
                    ['Revenue', '$84,210', '+12.4%', true],
                    [entities[0]?.name || 'Records', '2,318', '+86', true],
                    ['Open deals', '146', '+9', true],
                    ['Churn', '1.8%', '-0.4', false],
                  ].map(([l, v, d, up]) => (
                    <div key={l} className={styles.kpi}>
                      <p className={styles.kpiLabel}>{l}</p>
                      <p className={styles.kpiValue}>
                        {v}
                        <span className={up ? styles.kpiUp : styles.kpiDown}>{d}</span>
                      </p>
                    </div>
                  ))}
                </div>
                <div className={styles.appRow}>
                  <div className={styles.card}>
                    <p className={styles.cardTitle}>Revenue</p>
                    <p className={styles.cardSub}>Last 12 months</p>
                    <svg viewBox="0 0 340 110" preserveAspectRatio="none" className={styles.chart}>
                      <defs>
                        <linearGradient id="revFill" x1="0" x2="0" y1="0" y2="1">
                          <stop offset="0%" stopColor="rgb(var(--accent-rgb))" stopOpacity="0.55" />
                          <stop offset="100%" stopColor="rgb(var(--accent-rgb))" stopOpacity="0.02" />
                        </linearGradient>
                      </defs>
                      <path d={chart.area} fill="url(#revFill)" />
                      <path d={chart.line} fill="none" stroke="var(--c-accent)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
                    </svg>
                  </div>
                  <div className={styles.card}>
                    <p className={styles.cardTitle}>Recent activity</p>
                    <ul className={styles.activity}>
                      {[
                        ['Deal closed · Northwind', '2 min ago'],
                        ['New customer · Globex', '18 min ago'],
                        ['Invoice paid · Initech', '1 h ago'],
                      ].map(([t, when]) => (
                        <li key={t}>
                          <span className={styles.activityIcon} />
                          <span>
                            <b>{t}</b>
                            <small>{when}</small>
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
                {entities[0] && (
                  <div className={styles.card}>
                    <p className={styles.cardTitle}>{entities[0].name}</p>
                    <Table entity={entities[0]} rows={4} />
                  </div>
                )}
              </>
            )}

            {current !== pages[0] && entity && (
              <div className={styles.card}>
                <p className={styles.cardTitle}>All {entity.name.toLowerCase()}</p>
                <Table entity={entity} rows={7} />
              </div>
            )}

            {current !== pages[0] && !entity && (
              <div className={styles.appForms}>
                {(current?.sections?.length ? current.sections : ['Details', 'Preferences']).map((s) => (
                  <div key={s} className={styles.card}>
                    <p className={styles.cardTitle}>{s}</p>
                    <span className={styles.fakeInput} />
                    <span className={styles.fakeInput} />
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
