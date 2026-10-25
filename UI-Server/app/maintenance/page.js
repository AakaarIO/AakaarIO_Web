'use client';

/**
 * Maintenance.io — the layer after Deployer.io: monitor live applications,
 * understand problems, alert the right people, and repair safely.
 *
 *   left    monitored projects with their health (create / connect), with
 *           Bolt the robot on the panel's top edge
 *   main    the selected project: Overview (customisable widgets + website
 *           blueprint) · API Usage · Infrastructure · Incidents · Fix Center ·
 *           E-commerce (stores) · SEO · Monitoring · Reports · Alerts · Integrations ·
 *           Activity · Settings
 *   right   monitoring components (add / configure / pause), with Remy the
 *           cat sitting on the panel's top edge
 *
 * Every number comes from the Maintenance IO API (API-Server/app/maintenance);
 * a project that hasn't been checked yet says "Not connected", never "Healthy".
 * ?project=…&section=…&incident=… keeps the place (alert links open it).
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Activity, Bell, Bot, Coins, FileText, Gauge, Globe, HardDrive, LogIn, Plug, Radar, RotateCcw, Search, Server, Settings, ShieldAlert, ShoppingCart, SlidersHorizontal, Wallet, Wrench } from 'lucide-react';
import { mio } from '@/lib/maintenance';
import ConsoleHeader from '../prompt-entry/_components/ConsoleHeader';
import ShellGlyphs from '../prompt-entry/_components/ShellGlyphs';
import { trackGlass } from '../prompt-entry/_components/motionBase';
import pe from '../prompt-entry/prompt-entry.module.css';
import s from './maintenance.module.css';
import ECommerceAlerts from './_components/Commerce';
import InviteBanner from './_components/InviteBanner';
import ComponentRail from './_components/ComponentRail';
import MonitoringComponentRegistry from './_components/Components';
import FixCenter from './_components/FixCenter';
import { TaskDetail, TaskList } from './_components/Crew';
import MisoGuide, { BoltWatch, useCrewTalk } from './_components/MisoGuide';
import { useCrewQuestions } from './_components/crewQuestions';
import { ApiUsage, Infrastructure, Integrations, Reports } from './_components/Insights';
import { IncidentDetails, IncidentList } from './_components/Incidents';
import NotificationSettings from './_components/Notifications';
import SeoModule from './_components/Seo';
import MaintenanceOverview from './_components/Overview';
import { Inbox, ProjectSelector, ProjectSetup } from './_components/Projects';
import MaintenanceProjectSettings, { ActivityTimeline } from './_components/Settings';
import { TAB_TEXT, explain } from './_components/crewExplain';
import { HealthBadge, Skeleton } from './_components/ui';

// The project's sections, in four areas: the area switcher picks one, and its
// sections show as a single row of tabs underneath (it never wraps).
const GROUPS = [
  { id: 'monitor', label: 'Monitor', Icon: Radar, sections: ['overview', 'incidents', 'components', 'seo', 'commerce'] },
  { id: 'fix', label: 'Fix', Icon: Wrench, sections: ['fix', 'tasks'] },
  { id: 'cost', label: 'Usage & cost', Icon: Wallet, sections: ['usage', 'infra', 'reports'] },
  { id: 'setup', label: 'Setup', Icon: SlidersHorizontal, sections: ['notifications', 'integrations', 'activity', 'settings'] },
];
const SECTIONS = [
  { id: 'overview', label: 'Overview', Icon: Gauge },
  { id: 'usage', label: 'API Usage', Icon: Coins },
  { id: 'infra', label: 'Infrastructure', Icon: HardDrive },
  { id: 'incidents', label: 'Incidents', Icon: ShieldAlert },
  { id: 'fix', label: 'Fix Center', Icon: Wrench },
  { id: 'tasks', label: 'Bolt & Remy', Icon: Bot },
  { id: 'commerce', label: 'E-commerce', Icon: ShoppingCart, only: (p) => p.project_type === 'ecommerce' },
  { id: 'seo', label: 'SEO', Icon: Search },
  { id: 'components', label: 'Monitoring', Icon: Activity },
  { id: 'reports', label: 'Reports', Icon: FileText },
  { id: 'notifications', label: 'Alerts', Icon: Bell },
  { id: 'integrations', label: 'Integrations', Icon: Plug },
  { id: 'activity', label: 'Activity', Icon: Activity },
  { id: 'settings', label: 'Settings', Icon: Settings },
];
const groupOf = (sec) => GROUPS.find((g) => g.sections.includes(sec)) || GROUPS[0];
const FILTERS = [
  ['', 'All'],
  ['availability', 'Website'],
  ['api', 'API'],
  ['performance', 'Performance'],
  ['security', 'Security'],
  ['frontend', 'Frontend'],
  ['deployment', 'Deployments'],
  ['commerce', 'E-commerce'],
  ['database', 'Database'],
];

function readQuery() {
  if (typeof window === 'undefined') return {};
  const q = new URLSearchParams(window.location.search);
  return { project: q.get('project'), section: q.get('section'), incident: q.get('incident') };
}

export default function MaintenancePage() {
  const shellRef = useRef(null);
  const [projects, setProjects] = useState(null);
  const [fatal, setFatal] = useState(null);
  const [selected, setSelected] = useState(null);
  const [project, setProject] = useState(null);
  const [section, setSection] = useState('overview');
  const [incident, setIncident] = useState(null);
  const [taskId, setTaskId] = useState(null);
  const [crew, setCrew] = useState(null); // the selected project's Bolt & Remy tasks (for the mascots)
  const [range, setRange] = useState('24h');
  const [filter, setFilter] = useState('');
  const [setup, setSetup] = useState(false);
  const [members, setMembers] = useState([]);
  const [actionError, setActionError] = useState(null);
  const [intent, setIntent] = useState(null); // add / configure from the right panel
  const [version, setVersion] = useState(0); // bumps when components change (keeps both panels in step)

  const [invites, setInvites] = useState([]); // invitations waiting for an email confirmation

  const loadPortfolio = useCallback(async () => {
    try {
      const r = await mio.portfolio();
      const joined = r.projects.filter((p) => !p.invitation);
      setProjects(joined);
      setInvites(r.projects.filter((p) => p.invitation));
      setFatal(null);
      return joined;
    } catch (e) {
      if (['SIGNED_OUT', 'OFFLINE', 'NOT_INSTALLED'].includes(e.code)) setFatal(e);
      setProjects((p) => p || []);
      return null;
    }
  }, []);

  // first load: place from the URL, else the first project
  useEffect(() => {
    const t = setTimeout(async () => {
      const q = readQuery();
      const list = await loadPortfolio();
      if (q.section) setSection(q.section);
      if (q.incident) {
        setSection('incidents');
        setIncident(q.incident);
      }
      const pick = q.project && list?.some((p) => p.id === q.project) ? q.project : list?.[0]?.id;
      if (pick) setSelected(pick);
    }, 0);
    const poll = setInterval(loadPortfolio, 30000);
    return () => {
      clearTimeout(t);
      clearInterval(poll);
    };
  }, [loadPortfolio]);

  // the selected project's details + members (assignees)
  useEffect(() => {
    if (!selected) return undefined;
    let off = false;
    const t = setTimeout(async () => {
      try {
        const [p, m] = await Promise.all([mio.project(selected), mio.members(selected)]);
        if (off) return;
        setProject(p);
        setMembers(m.members);
      } catch (e) {
        if (!off) setFatal(['SIGNED_OUT', 'OFFLINE', 'NOT_INSTALLED'].includes(e.code) ? e : null);
      }
    }, 0);
    return () => {
      off = true;
      clearTimeout(t);
    };
  }, [selected]);

  // Bolt & Remy tasks of the selected project: the mascots announce updates
  useEffect(() => {
    if (!selected || fatal) return undefined;
    let off = false;
    const load = async () => {
      try {
        const r = await mio.tasks(selected);
        if (!off) setCrew(r.tasks);
      } catch {
        /* older API server, or offline — the mascots just stay quiet */
      }
    };
    const t = setTimeout(load, 0);
    const poll = setInterval(load, 15000);
    return () => {
      off = true;
      clearTimeout(t);
      clearInterval(poll);
    };
  }, [selected, fatal, version]);
  const latestFrom = (agent) => {
    const msgs = (crew || []).filter((t) => t.last_message?.agent === agent).map((t) => ({ key: `${t.id}:${t.last_message.at}`, text: t.last_message.text, kind: t.last_message.kind, status: t.status }));
    return msgs.sort((a, b) => (a.key.split(':').slice(1).join(':') < b.key.split(':').slice(1).join(':') ? 1 : -1))[0] || null;
  };

  // the active tab stays in view when the tab row scrolls (phones)
  useEffect(() => {
    document.querySelector('[data-subtabs] [aria-current=page]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [section, project]);

  // keep the place in the URL
  useEffect(() => {
    if (!selected) return;
    const q = new URLSearchParams({ project: selected, section, ...(incident ? { incident } : {}) });
    window.history.replaceState(null, '', `/maintenance?${q}`);
  }, [selected, section, incident]);

  const lastIn = useRef({}); // area → the tab last used in it
  const go = (sec, incidentId = null, flt = null) => {
    lastIn.current[groupOf(sec).id] = sec;
    setSection(sec);
    setIncident(incidentId);
    setTaskId(null);
    if (flt !== null) setFilter(flt);
  };
  const pickProject = (id) => {
    setSelected(id);
    setProject(null);
    setSection('overview');
    setIncident(null);
    setFilter('');
  };

  // "Add <component>" from a widget, the blueprint or API Usage: open the
  // component's settings form (the same flow as the right panel)
  const addKind = async (kind) => {
    try {
      const r = await mio.components(selected);
      const def = r.registry.find((d) => d.key === kind);
      if (!def) return;
      setFilter('');
      setSection('components');
      setIncident(null);
      setIntent({ mode: 'add', def, n: Date.now() });
    } catch (e) {
      setActionError(e);
    }
  };
  const changed = () => { setVersion((v) => v + 1); loadPortfolio(); };

  const sections = project ? SECTIONS.filter((x) => !x.only || x.only(project)) : SECTIONS;
  const current = projects?.find((p) => p.id === selected);
  useCrewTalk({ latestBolt: latestFrom('bolt'), latestMiso: latestFrom('miso'), current }); // Bolt and Remy reply to each other
  useCrewQuestions({ projectId: fatal ? null : selected, project, current, crew, go: (sec) => go(sec), addKind: (k) => addKind(k), openTask: (id) => { go('tasks'); setTaskId(id); }, onError: setActionError }); // …and ask you things

  return (
    <div className={`${pe.root} ${s.page}`}>
      <ConsoleHeader />
      <div ref={shellRef} className={s.shell}>
        <div className={pe.glow} aria-hidden="true" />
        <div className={pe.grid} aria-hidden="true" />
        <ShellGlyphs rootRef={shellRef} />

        <aside className={`${s.side} ${pe.glass} ${pe.glassDeep}`} onPointerMove={trackGlass} aria-label="Monitored projects">
          <BoltWatch projects={fatal ? null : projects} selected={selected} fatal={fatal} hidden={!!setup} latest={latestFrom('bolt')} />
          <ProjectSelector
            projects={fatal ? [] : projects}
            loading={!projects && !fatal}
            selected={selected}
            onSelect={pickProject}
            onCreate={() => setSetup(true)}
            maintAvailable={!fatal}
            onError={setActionError}
            onChanged={async (pickId) => {
              const list = await loadPortfolio();
              if (pickId) pickProject(pickId);
              else if (!selected && list?.length) pickProject(list[0].id);
            }}
          />
        </aside>

        <main className={s.main}>
          <div className={s.mainInner}>
            <header className={s.pageHead}>
              <div className={`${pe.eyebrow} ${pe.label}`}>
                <span className={pe.liveDot} aria-hidden="true" />
                After you ship
              </div>
              <div className={`${pe.heroMark} ${s.heroMark}`}>
                <h1 className={pe.wordmark} aria-label="Maintenance.io">
                  <span className={pe.wordLine} aria-hidden="true">
                    <span className={pe.letter}>
                      <span className={pe.letterLead}>M</span>
                    </span>
                    {'aintenance'.split('').map((c, i) => (
                      <span key={i} className={pe.letter}>
                        {c}
                      </span>
                    ))}
                    <span className={`${pe.letter} ${pe.letterAccent}`}>.</span>
                    <span className={`${pe.letter} ${pe.letterAccent}`}>
                      {'ı'}
                      <span className={`${pe.iDot} ${pe.ioDot}`} />
                    </span>
                    <span className={`${pe.letter} ${pe.letterAccent}`}>o</span>
                  </span>
                </h1>
              </div>
            </header>

            {actionError && (
              <div className={s.errorBox} role="alert">
                <span>{actionError.message}</span>
                <button type="button" className={s.linkBtn} onClick={() => setActionError(null)}>Dismiss</button>
              </div>
            )}
            {!fatal && (
              <InviteBanner invites={invites} onJoined={async () => {
                const first = invites[0]?.id;
                const list = await loadPortfolio();
                if (first && list?.some((p) => p.id === first)) setSelected(first);
              }} />
            )}
            {fatal ? (
              <section className={s.fatal}>
                {fatal.code === 'SIGNED_OUT' ? <LogIn size={20} /> : <Server size={20} />}
                <div>
                  <h2>{fatal.code === 'SIGNED_OUT' ? 'Sign in to use Maintenance IO' : fatal.code === 'OFFLINE' ? 'Can’t reach the API server' : 'Maintenance IO isn’t running on the API server'}</h2>
                  <p>{fatal.message}</p>
                  {fatal.code === 'SIGNED_OUT' ? (
                    <Link href="/login?next=/maintenance" className={s.btnPrimary}>Sign in</Link>
                  ) : (
                    <button type="button" className={s.btnGhost} onClick={() => window.location.reload()}><RotateCcw size={13} /> Try again</button>
                  )}
                </div>
              </section>
            ) : !projects ? (
              <Skeleton lines={6} />
            ) : !projects.length ? (
              <section className={s.welcome}>
                <h2>Start monitoring</h2>
                <p>Connect an application you deployed with Deployer.io — its live address, releases and rollback are linked automatically — or add any website you run.</p>
                <div className={s.rowActions}>
                  <button type="button" className={s.btnPrimary} onClick={() => setSetup(true)}><Globe size={14} /> Add a project</button>
                  <Link href="/deployer" className={s.btnGhost}>Deploy with Deployer.io</Link>
                </div>
              </section>
            ) : !project || !current ? (
              <Skeleton lines={6} />
            ) : (
              <>
                <div className={s.projectBar}>
                  <div>
                    <h2>{project.name}</h2>
                    <p>
                      {project.url ? <a href={project.url} target="_blank" rel="noopener noreferrer">{project.url.replace(/^https?:\/\//, '')}</a> : 'No address yet'}
                      {' · '}{project.environment} · {project.project_type}{project.source === 'deployer' ? ' · Deployer.io' : ''} · you’re {project.role}
                    </p>
                  </div>
                  <HealthBadge health={current.health} />
                  <Inbox onOpen={(n) => { if (n.project_id !== selected) pickProject(n.project_id); go(n.incident_id ? 'incidents' : 'overview', n.incident_id); }} />
                </div>
                <nav className={s.projectNav} aria-label="Project sections">
                  <div className={s.areas} role="tablist" aria-label="Areas">
                    {GROUPS.map((g) => {
                      const items = g.sections.filter((id) => sections.some((x) => x.id === id));
                      const active = groupOf(section).id === g.id;
                      const badge = g.id === 'monitor' ? current.open_incidents : g.id === 'fix' ? current.approvals_pending : 0;
                      return (
                        <button key={g.id} type="button" role="tab" className={s.area} aria-selected={active} onClick={() => { if (active) return; lastIn.current[groupOf(section).id] = section; go(items.includes(lastIn.current[g.id]) ? lastIn.current[g.id] : items[0]); }}>
                          <g.Icon size={14} aria-hidden="true" />
                          <span>{g.label}</span>
                          {badge > 0 && <span className={s.count} data-tone={g.id === 'fix' ? 'warn' : undefined}>{badge}</span>}
                        </button>
                      );
                    })}
                  </div>
                  <div className={s.subtabs} data-subtabs>
                    {groupOf(section).sections.map((id) => sections.find((x) => x.id === id)).filter(Boolean).map(({ id, label, Icon }) => (
                      <button key={id} type="button" className={s.tab} aria-current={section === id ? 'page' : undefined} onClick={() => go(id)} {...explain(TAB_TEXT[id]?.[0], `tab-${id}`, TAB_TEXT[id]?.[1])}>
                        <Icon size={14} aria-hidden="true" /> {label}
                        {id === 'incidents' && current.open_incidents > 0 && <span className={s.count}>{current.open_incidents}</span>}
                        {id === 'fix' && current.approvals_pending > 0 && <span className={s.count} data-tone="warn">{current.approvals_pending}</span>}
                      </button>
                    ))}
                  </div>
                </nav>

                {section === 'overview' && <MaintenanceOverview projectId={selected} role={project.role} hasUrl={!!project.url} range={range} onRange={setRange} go={go} version={version} onAddKind={addKind} onChanged={changed} />}
                {section === 'usage' && <ApiUsage projectId={selected} role={project.role} version={version} onAddKind={addKind} />}
                {section === 'infra' && <Infrastructure projectId={selected} role={project.role} />}
                {section === 'reports' && <Reports projectId={selected} role={project.role} />}
                {section === 'seo' && <SeoModule key={selected} projectId={selected} hasUrl={!!project.url} onOpenTask={(id) => { go('tasks'); setTaskId(id); }} />}
                {section === 'integrations' && <Integrations projectId={selected} go={go} />}
                {section === 'components' && (
                  <>
                    <div className={s.chips} role="tablist" aria-label="Filter components">
                      {FILTERS.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={filter === k} onClick={() => setFilter(k)}>{l}</button>)}
                    </div>
                    <MonitoringComponentRegistry projectId={selected} role={project.role} filter={filter} intent={intent} version={version} onChanged={() => { setVersion((v) => v + 1); loadPortfolio(); }} />
                  </>
                )}
                {section === 'incidents' && (incident
                  ? <IncidentDetails projectId={selected} incidentId={incident} role={project.role} members={members} onBack={() => setIncident(null)} onOpen={(id) => setIncident(id)} onOpenTask={(id) => { go('tasks'); setTaskId(id); }} />
                  : <IncidentList projectId={selected} onOpen={(id) => setIncident(id)} />)}
                {section === 'tasks' && (taskId
                  ? <TaskDetail projectId={selected} taskId={taskId} role={project.role} onBack={() => setTaskId(null)} onOpenIncident={(id) => go('incidents', id)} onOpenTask={(id) => setTaskId(id)} />
                  : <TaskList projectId={selected} version={version} onOpen={(id) => setTaskId(id)} />)}
                {section === 'fix' && <FixCenter projectId={selected} role={project.role} onOpenIncident={(id) => go('incidents', id)} />}
                {section === 'commerce' && <ECommerceAlerts projectId={selected} onOpenIncident={(id) => go('incidents', id)} go={go} />}
                {section === 'notifications' && <NotificationSettings projectId={selected} role={project.role} project={project} onProjectChange={setProject} />}
                {section === 'activity' && <ActivityTimeline projectId={selected} />}
                {section === 'settings' && (
                  <MaintenanceProjectSettings
                    key={project.id}
                    project={project}
                    role={project.role}
                    onChange={(p) => { setProject(p); loadPortfolio(); }}
                    onDeleted={async () => { const list = await loadPortfolio(); pickProject(list?.[0]?.id || null); }}
                  />
                )}
              </>
            )}
          </div>
        </main>

        {!fatal && project && selected && (
          <aside className={`${s.rail} ${pe.glass} ${pe.glassDeep}`} onPointerMove={trackGlass} aria-label="Monitoring components">
            <MisoGuide projectId={selected} current={current} fatal={fatal} hidden={!!setup} latest={latestFrom('miso')} />
            <ComponentRail
              projectId={selected}
              role={project.role}
              version={version}
              onChanged={() => { setVersion((v) => v + 1); loadPortfolio(); }}
              onAdd={(def) => { setFilter(''); setSection('components'); setIncident(null); setIntent({ mode: 'add', def, n: Date.now() }); }}
              onEdit={(component) => { setFilter(''); setSection('components'); setIncident(null); setIntent({ mode: 'edit', component, n: Date.now() }); }}
            />
          </aside>
        )}
      </div>
      {setup && (
        <ProjectSetup
          onClose={() => setSetup(false)}
          onCreated={async (p) => { setSetup(false); await loadPortfolio(); pickProject(p.id); }}
        />
      )}
    </div>
  );
}
