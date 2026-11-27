'use client';

/**
 * BuilderShell — the Code stage as the agents' build page
 * ----------------------------------------
 * What opens right after "Continue with Code" in CanvasIO:
 *
 *   1. the architecture the plan describes, drawn branch by branch
 *   2. the agents write the project — the file tabs and the code on the left,
 *      the live preview and the generated components beside it, the build log
 *      and stages along the bottom, the assistant / context on the right
 *
 * There is no tool rail here (that is the IDE's); the left panel follows the
 * page: the agents on Code, the tables on Database, the environments on
 * Deploy. The pill in the top bar offers the full IDE. All the state lives in
 * ../page.js; this only lays it out (see `c`).
 */

import Link from 'next/link';
import { useHomeHref } from '@/lib/homeHref';
import { ChevronDown, ChevronUp, FileText, GitBranch, LogIn, PanelRightOpen, Play } from 'lucide-react';
import { LogoMark } from '@/components/landing/sections/Footer';
import Architecture from './Architecture';
import BuilderCode from './BuilderCode';
import PillNav from './PillNav';
import Preview from './Preview';
import RightPanel from './RightPanel';
import { StatusDot } from './SidePanels';
import Terminal from './Terminal';
import { DatabaseView, DeployView } from './Views';
import styles from '../code.module.css';

export default function BuilderShell({ c, children }) {
  const home = useHomeHref();
  const { ws, phase, view } = c;
  const crumb = view === 'code' ? (phase === 'architecture' ? 'architecture' : c.editorPath || '') : view;

  return (
    <div className={styles.root} style={{ '--c-raise': '#141418', '--c-warn': '#f5b84a', '--c-info': '#6aa9ff', '--c-surface-2': '#08090B' }}>
      <div className={styles.glow} aria-hidden="true" />

      {/* ─── Top bar ─── */}
      <header className={styles.topbar}>
        <Link href={home} className={styles.brand} aria-label="AakaarIO home">
          <span className={styles.wordmark}>
            <LogoMark />
            <span>
              akaar<span className={styles.io}>IO</span>
            </span>
          </span>
        </Link>

        <PillNav active={c.activePill} onPick={c.onPill} />

        <div className={styles.topRight}>
          <button type="button" className={styles.topBtn} onClick={c.onPlan} title="The BlueprintIO plan">
            <FileText size={14} /> Plan
          </button>
          <span className={styles.branch}>
            <GitBranch size={12} /> main{c.changes ? ` · ${c.changes}` : ''}
          </span>
          <button type="button" className={styles.topBtnAccent} onClick={c.onRun} disabled={phase !== 'ready' || c.termBusy}>
            <Play size={13} /> Run
          </button>
          <Link href="/login" className={styles.signIn}>
            <LogIn size={14} /> Sign In
          </Link>
        </div>
      </header>

      <main data-lenis-prevent="" className={`${styles.shell} ${styles.noRail} ${c.rightOpen ? '' : styles.shellNoRight} ${c.full ? styles.shellFull : ''}`}>
        {/* ─── Side panel ─── */}
        {!c.full && <aside className={`${styles.panel} ${styles.builderSide}`}>{c.sidePanel}</aside>}

        {/* ─── Centre ─── */}
        <section className={`${styles.panel} ${styles.work}`}>
          <div className={styles.workHead}>
            <nav className={styles.crumbs} aria-label="Breadcrumbs">
              <Link href="/" className={styles.crumbHome}>~/aakaario</Link>
              <span className={styles.crumbSep}>/</span>
              <span>projects</span>
              <span className={styles.crumbSep}>/</span>
              <strong>{ws.slug}</strong>
              <span className={styles.crumbSep}>/</span>
              <span>{crumb}</span>
              <span className={styles.crumbCaret} aria-hidden="true" />
            </nav>
            <span className={styles.activeBadge}>
              <span className={(view === 'deploy' ? c.deploy.status === 'live' : phase === 'ready') ? styles.dotOk : styles.pulse} />
              {view === 'deploy' ? (c.deploy.status === 'idle' ? 'NO RELEASE YET' : c.deploy.status.toUpperCase()) : phase === 'ready' ? 'BUILD READY' : 'AGENTS ACTIVE'}
            </span>
          </div>

          <div className={styles.workBody}>
            {view === 'code' && phase === 'architecture' && <Architecture plan={ws.plan} />}

            {view === 'code' && phase !== 'architecture' && (
              <div className={`${styles.workGrid} ${c.full ? styles.workGridFull : ''}`}>
                <BuilderCode
                  tabs={c.codeTabs}
                  active={c.editorPath}
                  onSelect={c.onSelectTab}
                  onClose={c.onCloseTab}
                  content={c.editorContent}
                  writing={c.writing ? c.writing.chars : null}
                  onChange={c.onEdit}
                  modified={c.modified}
                  full={c.full}
                  onToggleFull={c.onToggleFull}
                />
                {!c.full && (
                  <div className={styles.rightCol}>
                    <Preview plan={ws.plan} running={c.webRunning} ready={c.frontendDone || phase === 'ready'} onStart={c.onToggleWeb} />
                    <div className={styles.components}>
                      <div className={styles.sectionHead}>
                        <span>GENERATED COMPONENTS</span>
                        <span>LIVE PREVIEW ↑</span>
                      </div>
                      <ul className={styles.componentGrid}>
                        {c.components.map((name, i) => (
                          <li key={name} className={`${styles.component} ${i < c.componentsDone ? styles.componentDone : ''}`}>
                            <StatusDot done={i < c.componentsDone} />
                            {name}
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                )}
              </div>
            )}

            {view === 'database' && <DatabaseView plan={ws.plan} selected={c.table} onSelect={c.onSelectTable} migrated={c.migrated} migrating={c.migrating} onMigrate={c.onMigrate} />}
            {view === 'deploy' && <DeployView deploy={c.deploy} run={c.deployRun} files={c.deployFiles} ready={phase === 'ready'} onDeploy={c.onDeploy} onRollback={c.onRollback} onCancel={c.onCancelDeploy} />}
          </div>

          {/* ─── Bottom panel ─── */}
          {!c.full && (
            <div className={`${styles.bottom} ${c.bottomOpen ? '' : styles.bottomClosed}`}>
              <div className={styles.bottomTabs} role="tablist">
                {[
                  ['terminal', 'Terminal'],
                  ['log', 'Build log'],
                  ['problems', 'Problems'],
                ].map(([id, label]) => (
                  <button key={id} type="button" role="tab" aria-selected={c.bottomTab === id} onClick={() => c.onBottomTab(id)}>
                    {label}
                    {id === 'problems' && <i>{c.problemCount}</i>}
                  </button>
                ))}
                <div className={styles.stagesInline}>
                  {c.stages.map((s, i) => (
                    <span key={s} className={`${styles.stage} ${i < c.stagesDone ? styles.stageDone : ''}`}>
                      <StatusDot done={i < c.stagesDone} />
                      {s}
                    </span>
                  ))}
                </div>
                <button type="button" className={styles.iconBtn} onClick={c.onToggleBottom} aria-label={c.bottomOpen ? 'Collapse panel' : 'Expand panel'}>
                  {c.bottomOpen ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
                </button>
              </div>
              {c.bottomOpen && (
                <div className={styles.bottomBody} data-scroll>
                  {c.bottomTab === 'terminal' && <Terminal lines={c.term} prompt={`~/${ws.slug} (main) $`} onCommand={c.onCommand} busy={c.termBusy || phase !== 'ready'} />}
                  {c.bottomTab === 'log' && (
                    <div className={styles.logLines}>
                      {c.log.map((l, i) => (
                        <p key={i} className={styles.logLine}>
                          <span className={styles.logWho}>{l.who}</span>
                          <span className={styles.logSep}>›</span>
                          <span className={styles.logVerb}>{l.verb}</span>
                          <span className={styles.logWhat}>{l.what}</span>
                        </p>
                      ))}
                    </div>
                  )}
                  {c.bottomTab === 'problems' && c.problemsNode}
                </div>
              )}
            </div>
          )}
        </section>

        {/* ─── Right ─── */}
        {c.full ? null : c.rightOpen ? (
          <RightPanel ws={ws} messages={c.messages} onAsk={c.onAsk} busy={c.asking} onOpenPlan={c.onPlan} onOpenCanvas={c.onDesign} onHide={c.onHideRight} />
        ) : (
          <button type="button" className={styles.panelToggle} onClick={c.onShowRight} aria-label="Show assistant">
            <PanelRightOpen size={16} />
          </button>
        )}
      </main>

      {children}
    </div>
  );
}
