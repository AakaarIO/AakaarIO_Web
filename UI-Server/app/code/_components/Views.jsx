'use client';

/**
 * Centre views for the Database and Deploy tabs of the Code section.
 *  - DatabaseView: the schema as cards (foreign keys marked), the rows of
 *    the selected table, and the migration status with a Run button.
 *  - DeployView: environments, the build → deploy pipeline with live step
 *    status, the live URL and the deployment history.
 */

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Database, ExternalLink, Play, Rocket, RotateCcw } from 'lucide-react';
import { api } from '@/lib/sitehost';
import { ENVS, Preflight, RunCard, StatusPill } from '../../deployer/_shared/DeployUi';
import { fake } from './Preview';
import styles from '../code.module.css';
import { DotGridLines } from '@/components/common/DotGridSkeleton';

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

export const DEPLOY_ENVS = [
  { id: 'preview', name: 'Preview', detail: 'A private link to check a change' },
  { id: 'staging', name: 'Staging', detail: 'Tested before it goes public' },
  { id: 'production', name: 'Production', detail: 'What your visitors see' },
];

// The Deploy tab: this workspace's real deployments, deployed straight from
// here through the Site Host engine (the same pieces as Deployer.io):
// a pre-flight check of the workspace, one button per environment, the live
// pipeline + build log, and history with open / roll back.
export function DeployView({ deploy, run, files, ready, onDeploy, onRollback, onCancel }) {
  const [analysis, setAnalysis] = useState(null);
  const [analyzing, setAnalyzing] = useState(false);

  // What deploying this workspace would do — re-checked when the files change.
  useEffect(() => {
    if (!ready || !files || !Object.keys(files).length) return undefined;
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      setAnalyzing(true);
      try {
        setAnalysis(await api.analyze(files, ctrl.signal));
      } catch (err) {
        if (err?.name !== 'AbortError') setAnalysis({ ok: false, error: { code: err.code, message: err.message } });
      } finally {
        setAnalyzing(false);
      }
    }, 600);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [files, ready]);

  const engineDown = deploy.error && ['NOT_INSTALLED', 'OFFLINE', 'SIGNED_OUT'].includes(deploy.error.code);
  const blocked = !ready || analyzing || !analysis?.ok || run.running || run.busy || engineDown;

  return (
    <div className={styles.deployView}>
      <div className={styles.viewHead}>
        <div>
          <h2>
            <Rocket size={16} /> Build & deploy
          </h2>
          <p>Every release is checked before it goes live; the previous one stays one click away.</p>
        </div>
        <Link href="/deployer" className={styles.smallBtn}>
          Open Deployer.io <ExternalLink size={11} />
        </Link>
      </div>

      {engineDown ? (
        <div className={styles.deployNotice} role="status">
          <b>{deploy.error.code === 'SIGNED_OUT' ? 'Sign in to deploy' : 'The deployment engine isn’t running'}</b>
          <span>
            {deploy.error.code === 'SIGNED_OUT' ? (
              <>
                Deployments belong to your account. <Link href="/login?next=/code">Sign in</Link>
              </>
            ) : (
              deploy.error.message
            )}
          </span>
        </div>
      ) : (
        ready && (
          <div className={styles.deployPreflight}>
            <Preflight analysis={analysis} analyzing={analyzing} />
          </div>
        )
      )}

      <div className={styles.envCards}>
        {ENVS.map((e) => {
          const live = deploy.targets[e.id];
          return (
            <div key={e.id} className={styles.envCard} data-live={live ? 'true' : 'false'}>
              <b>{e.label}</b>
              <small>{e.hint}</small>
              {live ? (
                <a href={live.url} target="_blank" rel="noopener noreferrer" className={styles.liveUrl}>
                  {live.url.replace(/^https?:\/\//, '')} <ExternalLink size={11} />
                </a>
              ) : (
                <small className={styles.dim}>Not deployed</small>
              )}
              <button type="button" className={e.id === 'production' ? styles.smallBtnAccent : styles.smallBtn} onClick={() => onDeploy(e.id)} disabled={blocked}>
                <Rocket size={12} /> Deploy to {e.label.toLowerCase()}
              </button>
            </div>
          );
        })}
      </div>

      {!ready && <p className={styles.sideEmpty}>Deploys unlock when the agents have finished the build.</p>}

      <RunCard run={run} onCancel={onCancel} className={styles.deployRunCard} />

      <p className={styles.sectionLabel}>HISTORY</p>
      {deploy.history.length > 0 ? (
        <ul className={styles.deployHistory}>
          {deploy.history.map((h) => (
            <li key={h.id} title={h.error?.message || ''}>
              <button type="button" className={styles.deployHistoryMain} onClick={() => run.follow(h.raw)} title="Show this deployment and its log">
                <span className={styles.svcDot} data-on={h.status === 'LIVE' ? 'true' : 'false'} />
                <b>{h.env}</b>
                <StatusPill status={h.status} />
                <small>{h.when}</small>
              </button>
              {h.url && (
                <a href={h.url} target="_blank" rel="noopener noreferrer" aria-label="Open this exact release" title="Open this exact release">
                  <ExternalLink size={12} />
                </a>
              )}
              {h.raw.rollback_available && (
                <button type="button" className={styles.deployHistoryAction} onClick={() => onRollback(h.raw)} title="Roll back to this release" aria-label="Roll back to this release">
                  <RotateCcw size={12} />
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        deploy.loading ? <DotGridLines lines={2} label="Loading deployments…" /> : <p className={styles.sideEmpty}>Nothing deployed yet.</p>
      )}
    </div>
  );
}
