'use client';

/**
 * Database view and deployment sidebar stage labels.
 *  - DatabaseView: the schema as cards (foreign keys marked), the rows of
 *    the selected table, and the migration status with a Run button.
 *  - DeployView: environments, the build → deploy pipeline with live step
 *    status, the live URL and the deployment history.
 */

import { Database, Play } from 'lucide-react';
import { fake } from './Preview';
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

export const PIPELINE = ['Queued', 'Validate', 'Build & scan', 'Provision', 'Health check', 'Activate', 'Live'];

export const DEPLOY_ENVS = [
  { id: 'preview', name: 'Preview', detail: 'Every change gets its own link' },
  { id: 'staging', name: 'Staging', detail: 'Tested before production' },
  { id: 'production', name: 'Production', detail: 'What your users see' },
];
