'use client';

/**
 * Centre views for the Database and Deploy tabs of the Code section.
 *  - DatabaseView: the schema as cards (foreign keys marked), the rows of
 *    the selected table, and the migration status with a Run button.
 *  - DeployView: environments, the build → deploy pipeline with live step
 *    status, the live URL and the deployment history.
 */

import { Check, Database, ExternalLink, Play, Rocket } from 'lucide-react';
import { fake } from './Preview';
import { projectSlug } from '@/lib/project';
import styles from '../code.module.css';

const TYPE = (f) => (/At$|date/i.test(f) ? 'datetime' : /price|amount|total|value|rating|stock|duration|size/i.test(f) ? 'float' : /Id$/.test(f) || f === 'id' ? 'uuid' : 'text');

export function DatabaseView({ plan, selected, onSelect, migrated, migrating, onMigrate }) {
  const table = plan.dev.entities.find((e) => e.name === selected) || plan.dev.entities[0];
  const cols = table ? table.fields.filter((f) => !/Hash$/.test(f)) : [];
  return (
    <div className={styles.dbView}>
      <div className={styles.viewHead}>
        <div>
          <h2>
            <Database size={16} /> Database
          </h2>
          <p>
            PostgreSQL · {plan.dev.entities.length} tables · {migrated ? 'up to date' : 'migration pending'}
          </p>
        </div>
        <button type="button" className={styles.smallBtnAccent} onClick={onMigrate} disabled={migrating || migrated}>
          <Play size={12} /> {migrating ? 'Migrating…' : migrated ? 'Migrated' : 'Run migration'}
        </button>
      </div>

      <div className={styles.schema}>
        {plan.dev.entities.map((e) => (
          <button key={e.name} type="button" className={styles.entityCard} data-active={e.name === table?.name ? 'true' : 'false'} onClick={() => onSelect(e.name)}>
            <b>{e.name}</b>
            <ul>
              {e.fields.map((f) => (
                <li key={f}>
                  <span data-key={f === 'id' ? 'pk' : /Id$/.test(f) ? 'fk' : undefined}>{f}</span>
                  <small>{f === 'id' ? 'PK' : /Id$/.test(f) ? `→ ${f.replace(/Id$/, '')}` : TYPE(f)}</small>
                </li>
              ))}
            </ul>
          </button>
        ))}
      </div>

      {table && (
        <div className={styles.dataGrid}>
          <p className={styles.sectionLabel}>
            {table.name.toUpperCase()} · {migrated ? '128 rows' : 'not created yet'}
          </p>
          {migrated ? (
            <div className={styles.gridScroll}>
              <table className={styles.gridTable}>
                <thead>
                  <tr>
                    {cols.map((c) => (
                      <th key={c}>{c}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {Array.from({ length: 6 }, (_, r) => (
                    <tr key={r}>
                      {cols.map((c) => (
                        <td key={c}>{c === 'id' ? `${table.name.slice(0, 1).toLowerCase()}_${1024 + r}` : fake(c, r)}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className={styles.sideEmpty}>Run the migration to create the tables and seed sample rows.</p>
          )}
        </div>
      )}
    </div>
  );
}

// The Deploy Agent's real steps (API-Server app/agents/deploy/engine.py),
// grouped into what a person cares about.
export const PIPELINE = ['Connect frontend + backend', 'Upload source', 'Build image', 'Configure secrets & database', 'Ship to AWS', 'Health check'];
const STEP_GROUP = { connect: 0, upload: 1, repository: 1, build: 2, configure: 3, task: 3, target_group: 4, route: 4, dns: 4, service: 4, stabilise: 4, verify: 5 };

/** Index of the first PIPELINE group not finished yet, from the server's step list. */
export function pipelineStep(steps = []) {
  let done = -1;
  for (const s of steps) {
    const g = STEP_GROUP[s.name];
    if (g === undefined) continue;
    if (s.status === 'done') done = Math.max(done, g);
  }
  const running = steps.find((s) => s.status === 'running');
  return running && STEP_GROUP[running.name] !== undefined ? STEP_GROUP[running.name] : done + 1;
}

export const DEPLOY_ENVS = [
  { id: 'preview', name: 'Preview', detail: 'Every change gets its own link' },
  { id: 'staging', name: 'Staging', detail: 'Tested before production' },
  { id: 'production', name: 'Production', detail: 'What your users see' },
];
export const envUrl = (id, slug) => (id === 'production' ? `${slug}.aakaar.app` : `${id}-${slug}.aakaar.app`);

export function DeployView({ plan, deploy, onDeploy, ready }) {
  const host = plan.system.infrastructure[0]?.replace(/ \(recommended\)/, '') || 'Aakaar Cloud';
  const envs = DEPLOY_ENVS;
  const slug = projectSlug(plan.name);
  return (
    <div className={styles.deployView}>
      <div className={styles.viewHead}>
        <div>
          <h2>
            <Rocket size={16} /> Build & deploy
          </h2>
          <p>
            {host} · {plan.system.deployment[1] || 'Staging, then production'}
          </p>
        </div>
      </div>

      <div className={styles.envCards}>
        {envs.map((e) => {
          const live = deploy.history.find((h) => h.env === e.id);
          return (
            <div key={e.id} className={styles.envCard} data-live={live ? 'true' : 'false'}>
              <b>{e.name}</b>
              <small>{e.detail}</small>
              {live?.url ? (
                <a href={live.url} target="_blank" rel="noopener noreferrer" className={styles.liveUrl}>
                  {live.url.replace(/^https?:\/\//, '')} <ExternalLink size={11} />
                </a>
              ) : live ? (
                <small className={styles.dim}>{live.bundled ? 'Bundle ready · AWS not configured' : envUrl(e.id, slug)}</small>
              ) : (
                <small className={styles.dim}>Not deployed</small>
              )}
              <button type="button" className={e.id === 'production' ? styles.smallBtnAccent : styles.smallBtn} onClick={() => onDeploy(e.id)} disabled={!ready || deploy.status === 'running'}>
                <Rocket size={12} /> Deploy to {e.name.toLowerCase()}
              </button>
            </div>
          );
        })}
      </div>

      <p className={styles.sectionLabel}>PIPELINE{deploy.env ? ` · ${deploy.env.toUpperCase()}` : ''}</p>
      <ol className={styles.pipeline}>
        {PIPELINE.map((s, i) => {
          const st = deploy.status === 'idle' ? 'todo' : i < deploy.step ? 'done' : i === deploy.step && deploy.status === 'running' ? 'active' : deploy.status === 'live' ? 'done' : 'todo';
          return (
            <li key={s} data-state={st}>
              <span className={styles.pipeIcon}>{st === 'done' ? <Check size={12} strokeWidth={3} /> : st === 'active' ? <span className={styles.spin} /> : i + 1}</span>
              {s}
            </li>
          );
        })}
      </ol>

      {!ready && <p className={styles.sideEmpty}>Deploys unlock when the agents have finished the build.</p>}
      {deploy.error && <p className={styles.sideEmpty} role="alert">{deploy.error}</p>}

      {deploy.history.length > 0 && (
        <>
          <p className={styles.sectionLabel}>HISTORY</p>
          <ul className={styles.deployHistory}>
            {deploy.history.map((h) => (
              <li key={h.id}>
                <span className={styles.svcDot} data-on="true" />
                <b>{h.env}</b>
                <code>{h.commit}</code>
                <small>{h.when}</small>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
