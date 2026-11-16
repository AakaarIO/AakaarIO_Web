'use client';

/**
 * PlanSheet
 * ----------------------------------------
 * Blueprint.io's final project plan, laid out to scan: section links on
 * the left, the plan on the right. Used on Build.io (with the "Open
 * Canvas" action), and from Canvas.io and Code so the requirements stay
 * one click away. Self-contained styles, so it looks the same on every
 * page.
 *
 * Props: plan, open, onClose, action ({ label, onClick }) — optional,
 * onDesignChange (change => void) — optional; when given, the Design system
 * section lets the person pick a design direction and brand (DesignStudio).
 */

import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, X } from 'lucide-react';
import { PLAN_SECTIONS } from '@/app/prompt-entry/_components/plan';
import { TOPIC_LABEL } from '@/app/prompt-entry/_components/discovery';
import DesignStudio from './DesignStudio';
import styles from './plan-sheet.module.css';

function Group({ title, items }) {
  return (
    <div className={styles.group}>
      <h4 className={styles.groupTitle}>{title}</h4>
      <ul className={styles.itemList}>
        {items.map((i) => (
          <li key={i.name}>
            <b>{i.name}</b>
            {i.detail && <span>{i.detail}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Bullets({ items }) {
  return (
    <ul className={styles.bullets}>
      {items.map((t) => (
        <li key={t}>{t}</li>
      ))}
    </ul>
  );
}

function Chips({ items }) {
  return (
    <ul className={styles.chips}>
      {items.map((t) => (
        <li key={t}>{t}</li>
      ))}
    </ul>
  );
}

export default function PlanSheet({ plan, open, onClose, action, onDesignChange }) {
  const bodyRef = useRef(null);
  const [active, setActive] = useState(PLAN_SECTIONS[0].id);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  // Highlight the section being read.
  useEffect(() => {
    const body = bodyRef.current;
    if (!open || !body) return undefined;
    const onScroll = () => {
      const top = body.getBoundingClientRect().top;
      let current = PLAN_SECTIONS[0].id;
      for (const s of PLAN_SECTIONS) {
        const el = body.querySelector(`#plan-${s.id}`);
        if (el && el.getBoundingClientRect().top - top < 120) current = s.id;
      }
      setActive(current);
    };
    body.addEventListener('scroll', onScroll, { passive: true });
    return () => body.removeEventListener('scroll', onScroll);
  }, [open]);

  if (!open || !plan) return null;

  const go = (id) => bodyRef.current?.querySelector(`#plan-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  const { overview, requirements, tech, system, dev, design, roadmap } = plan;

  return (
    <div className={styles.backdrop} onClick={onClose}>
      <div className={styles.sheet} role="dialog" aria-modal="true" aria-labelledby="plan-sheet-title" onClick={(e) => e.stopPropagation()}>
        <header className={styles.head}>
          <div>
            <p className={styles.kicker}>
              Blueprint<span>.io</span> · Project plan
            </p>
            <h2 id="plan-sheet-title" className={styles.title}>
              {plan.name}
            </h2>
            <p className={styles.meta}>
              {plan.typeLabel} · {plan.source === 'agent' ? 'Blueprint AI analysis' : 'Built-in analysis'} · {requirements.coreFeatures.length} features ·{' '}
              {dev.endpoints.length} API routes
            </p>
          </div>
          <div className={styles.headActions}>
            {action && (
              <button type="button" className={styles.primary} onClick={action.onClick}>
                {action.label}
                <ArrowUpRight size={16} aria-hidden="true" />
              </button>
            )}
            <button type="button" className={styles.close} onClick={onClose} aria-label="Close the plan">
              <X size={18} aria-hidden="true" />
            </button>
          </div>
        </header>

        <div className={styles.layout}>
          <nav className={styles.nav} aria-label="Plan sections">
            {PLAN_SECTIONS.map((s, i) => (
              <button key={s.id} type="button" className={styles.navItem} data-active={active === s.id ? 'true' : 'false'} onClick={() => go(s.id)}>
                <span className={styles.navNum}>{String(i + 1).padStart(2, '0')}</span>
                {s.label}
              </button>
            ))}
          </nav>

          <div ref={bodyRef} className={styles.body}>
            {/* 1 */}
            <section id="plan-overview" className={styles.section}>
              <h3 className={styles.h}>Project overview</h3>
              <p className={styles.lead}>{overview.description}</p>
              <blockquote className={styles.quote}>“{overview.prompt}”</blockquote>
              <div className={styles.grid3}>
                <div className={styles.stat}>
                  <span>Business objective</span>
                  <b>{overview.objective}</b>
                </div>
                <div className={styles.stat}>
                  <span>Product goal</span>
                  <b>{overview.goal}</b>
                </div>
                <div className={styles.stat}>
                  <span>Target users</span>
                  <b>{overview.targetUsers}</b>
                </div>
              </div>
              {plan.answers.length > 0 && (
                <details className={styles.answers}>
                  <summary>What you told Blueprint.io ({plan.answers.length})</summary>
                  <dl>
                    {plan.answers.map((a) => (
                      <div key={a.topic}>
                        <dt>{TOPIC_LABEL[a.topic] || a.topic}</dt>
                        <dd>{a.answer}</dd>
                      </div>
                    ))}
                  </dl>
                </details>
              )}
            </section>

            {/* 2 */}
            <section id="plan-requirements" className={styles.section}>
              <h3 className={styles.h}>Product requirements</h3>
              <h4 className={styles.sub}>Core features</h4>
              <Chips items={requirements.coreFeatures.map((f) => f.label)} />
              <h4 className={styles.sub}>Functional requirements</h4>
              <Bullets items={requirements.functional} />
              <h4 className={styles.sub}>User flows</h4>
              <div className={styles.flows}>
                {requirements.flows.map((f) => (
                  <div key={f.name} className={styles.flow}>
                    <b>{f.name}</b>
                    <ol>
                      {f.steps.map((s) => (
                        <li key={s}>{s}</li>
                      ))}
                    </ol>
                  </div>
                ))}
              </div>
              <h4 className={styles.sub}>User roles</h4>
              <table className={styles.table}>
                <tbody>
                  {requirements.roles.map((r) => (
                    <tr key={r.name}>
                      <th>{r.name}</th>
                      <td>{r.can}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>

            {/* 3 */}
            <section id="plan-tech" className={styles.section}>
              <h3 className={styles.h}>Technical architecture</h3>
              <div className={styles.grid3}>
                <Group title="Frontend" items={tech.frontend} />
                <Group title="Backend" items={tech.backend} />
                <Group title="Database" items={tech.database} />
                <Group title="Authentication" items={tech.auth} />
                <Group title="APIs" items={tech.apis} />
                <Group title="Third-party integrations" items={tech.integrations} />
              </div>
            </section>

            {/* 4 */}
            <section id="plan-system" className={styles.section}>
              <h3 className={styles.h}>System architecture</h3>
              <h4 className={styles.sub}>Services</h4>
              <div className={styles.services}>
                {system.services.map((s, i) => (
                  <div key={s.name} className={styles.service}>
                    <b>{s.name}</b>
                    <span>{s.detail}</span>
                    {i < system.services.length - 1 && <i aria-hidden="true" />}
                  </div>
                ))}
              </div>
              <div className={styles.grid2}>
                <div>
                  <h4 className={styles.sub}>Data flow</h4>
                  <ol className={styles.numbered}>
                    {system.dataFlow.map((s) => (
                      <li key={s}>{s}</li>
                    ))}
                  </ol>
                </div>
                <div>
                  <h4 className={styles.sub}>API communication</h4>
                  <Bullets items={system.apiCommunication} />
                  <h4 className={styles.sub}>Infrastructure</h4>
                  <Bullets items={system.infrastructure} />
                  <h4 className={styles.sub}>Deployment architecture</h4>
                  <Bullets items={system.deployment} />
                </div>
              </div>
            </section>

            {/* 5 */}
            <section id="plan-dev" className={styles.section}>
              <h3 className={styles.h}>Development plan</h3>
              <div className={styles.grid2}>
                <div>
                  <h4 className={styles.sub}>Feature breakdown</h4>
                  <Chips items={dev.features} />
                  <h4 className={styles.sub}>Components</h4>
                  <Chips items={dev.components} />
                  <h4 className={styles.sub}>Backend modules</h4>
                  <Chips items={dev.modules} />
                  <h4 className={styles.sub}>Dependencies</h4>
                  <Chips items={dev.dependencies} />
                </div>
                <div>
                  <h4 className={styles.sub}>Database entities</h4>
                  <div className={styles.entities}>
                    {dev.entities.map((e) => (
                      <div key={e.name} className={styles.entity}>
                        <b>{e.name}</b>
                        <code>{e.fields.join(' · ')}</code>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
              <h4 className={styles.sub}>API endpoints</h4>
              <table className={styles.table}>
                <tbody>
                  {dev.endpoints.map((ep) => (
                    <tr key={`${ep.method}${ep.path}`}>
                      <th>
                        <span className={styles.method} data-method={ep.method}>
                          {ep.method}
                        </span>
                      </th>
                      <td>
                        <code>{ep.path}</code>
                      </td>
                      <td className={styles.dim}>{ep.description}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>

            {/* 6 */}
            <section id="plan-design" className={styles.section}>
              <h3 className={styles.h}>Design system</h3>
              {/* Build.io: choose the direction and brand; elsewhere the plan is read-only */}
              {onDesignChange && <DesignStudio plan={plan} onChange={onDesignChange} />}
              <div className={styles.grid3}>
                <div className={styles.stat}>
                  <span>UI direction</span>
                  <b>{design.direction}</b>
                </div>
                {design.template && (
                  <div className={styles.stat}>
                    <span>Template</span>
                    <b>
                      {design.template.name}
                      {design.template.style ? ` · ${design.template.style}` : ''}
                    </b>
                  </div>
                )}
                <div className={styles.stat}>
                  <span>Layout</span>
                  <b>{design.layout}</b>
                </div>
                <div className={styles.stat}>
                  <span>Responsive</span>
                  <b>{design.responsive}</b>
                </div>
              </div>
              <h4 className={styles.sub}>Colours</h4>
              <ul className={styles.swatches}>
                {design.colors.map((c) => (
                  <li key={c.name}>
                    <span style={{ background: c.hex }} />
                    <b>{c.name}</b>
                    <code>{c.hex}</code>
                  </li>
                ))}
              </ul>
              <h4 className={styles.sub}>Typography</h4>
              <p className={styles.text}>{design.typography}</p>
              <h4 className={styles.sub}>Components</h4>
              <Chips items={design.components} />
            </section>

            {/* 7 */}
            <section id="plan-roadmap" className={styles.section}>
              <h3 className={styles.h}>Implementation roadmap</h3>
              <ol className={styles.roadmap}>
                {roadmap.map((r) => (
                  <li key={r.phase}>
                    <span className={styles.phase}>{r.phase}</span>
                    <b>{r.title}</b>
                    <ul>
                      {r.items.map((i) => (
                        <li key={i}>{i}</li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ol>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
