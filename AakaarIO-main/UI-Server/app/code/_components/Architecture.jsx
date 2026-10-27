'use client';

/**
 * Architecture
 * ----------------------------------------
 * The first thing the agents show: the project and the four parts they are
 * about to build — Frontend (screens), Backend (API modules), Database
 * (tables) and Integrations — joined by curved branches that draw in.
 * Everything comes from the Blueprint.io plan.
 */

import styles from '../code.module.css';

const X = [125, 375, 625, 875];
const human = (m) =>
  ({ auth: 'Authentication', user: 'Users', analytics: 'Analytics API', billing: 'Billing', notifications: 'Notifications', jobs: 'Background jobs' })[m] ||
  m.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

export function architectureOf(plan) {
  const features = plan.requirements.coreFeatures.map((f) => f.id);
  const integrations = [
    ...(features.includes('user_accounts') ? ['Authentication'] : []),
    ...plan.tech.integrations.filter((i) => i.name !== 'None yet').map((i) => i.name),
    ...(features.includes('email') ? ['Email'] : []),
    ...(features.includes('analytics') ? ['Analytics'] : []),
  ];
  return [
    { id: 'frontend', title: 'Frontend', items: plan.pages.filter((p) => p.path !== '/login').map((p) => p.name).slice(0, 5) },
    { id: 'backend', title: 'Backend', items: plan.dev.modules.filter((m) => m !== 'jobs').map(human).slice(0, 5) },
    { id: 'database', title: 'Database', items: plan.dev.entities.map((e) => e.name).slice(0, 5) },
    { id: 'integrations', title: 'Integrations', items: [...new Set(integrations)].slice(0, 5).concat(integrations.length ? [] : ['None yet']) },
  ];
}

export default function Architecture({ plan }) {
  const parts = architectureOf(plan);
  return (
    <div className={styles.arch}>
      <div className={styles.archRoot}>
        <span className={styles.archKicker}>Project</span>
        <b>{plan.name}</b>
      </div>
      <svg className={styles.archLines} viewBox="0 0 1000 120" preserveAspectRatio="none" aria-hidden="true">
        {X.map((x, i) => (
          <path
            key={x}
            d={`M500,0 C500,70 ${x},40 ${x},120`}
            pathLength="1"
            className={styles.archPath}
            style={{ animationDelay: `${0.25 + i * 0.12}s` }}
            vectorEffect="non-scaling-stroke"
          />
        ))}
      </svg>
      <div className={styles.archCards}>
        {parts.map((p, i) => (
          <div key={p.id} className={styles.archCard} style={{ animationDelay: `${0.55 + i * 0.12}s` }}>
            <span className={styles.archKicker}>{p.title}</span>
            <ul>
              {p.items.map((it) => (
                <li key={it}>{it}</li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
}
