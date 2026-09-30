'use client';

/**
 * Code — the last stage of the workflow.
 * ----------------------------------------
 * Landing → Build.io → Blueprint.io (questions → analysis → plan)
 *   → Canvas.io (visual design) → Code
 *
 * Opens on the project context (lib/project.js), never on an empty state:
 * the architecture the plan describes, then the agents write the project —
 * frontend, backend, database schema and tests — file by file, shaped by
 * the plan and the Canvas.io screens. After that it is a developer
 * environment on that code:
 *
 *   activity bar  Agents · Explorer · Source control · Database · API ·
 *                 Environment · Services
 *   centre        Code (editor + live preview) · Database · Deploy
 *   bottom        Terminal · Build log · Problems
 *   right         AI assistant · Context (prompt → plan → canvas → requirements)
 *
 * Edits, commits, env vars, the migration and deploys are saved back into
 * the project, so leaving for Canvas.io and coming back resumes here.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Bot,
  ChevronDown,
  ChevronUp,
  Database,
  FileText,
  Files,
  GitBranch,
  KeyRound,
  LogIn,
  PanelRightOpen,
  Play,
  Plug,
  Server,
} from 'lucide-react';
import { LogoMark } from '@/components/landing/sections/Footer';
import PlanSheet from '@/components/blueprint/PlanSheet';
import { loadProject, saveProject } from '@/lib/project';
import { kebab } from '@/app/prompt-entry/_components/plan';
import { buildWorkspace } from './_lib/workspace';
import Architecture from './_components/Architecture';
import CodeEditor from './_components/CodeEditor';
import Preview from './_components/Preview';
import Terminal from './_components/Terminal';
import RightPanel from './_components/RightPanel';
import { AgentsPanel, ApiPanel, DatabasePanel, EnvPanel, ExplorerPanel, GitPanel, ServicesPanel, StatusDot } from './_components/SidePanels';
import { DatabaseView, DeployView, PIPELINE } from './_components/Views';
import styles from './code.module.css';

const ARCH_MS = 3400;
const STAGES = ['Blueprint', 'Frontend', 'Backend', 'Database', 'Authentication', 'Testing'];
const VERBS = { blueprint: 'write', frontend: 'generate', backend: 'create', database: 'write schema', validation: 'write test' };

const RAIL = [
  { id: 'agents', label: 'Agents', Icon: Bot },
  { id: 'explorer', label: 'Explorer', Icon: Files },
  { id: 'git', label: 'Source control', Icon: GitBranch },
  { id: 'database', label: 'Database', Icon: Database },
  { id: 'api', label: 'API', Icon: Plug },
  { id: 'env', label: 'Environment', Icon: KeyRound },
  { id: 'run', label: 'Services', Icon: Server },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const now = () => new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const hash = () => Math.random().toString(16).slice(2, 9);
const reduced = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export default function CodePage() {
  const router = useRouter();
  const [ws, setWs] = useState(null);

  // Workspace state
  const [contents, setContents] = useState({});
  const [committed, setCommitted] = useState({});
  const [order, setOrder] = useState([]);
  const [phase, setPhase] = useState('architecture'); // architecture | generating | ready
  const [writing, setWriting] = useState(null); // { path, chars }
  const [agentState, setAgentState] = useState({});
  const [tabs, setTabs] = useState([]);
  const [active, setActive] = useState(null);
  const [log, setLog] = useState([]);
  const [term, setTerm] = useState([]);
  const [termBusy, setTermBusy] = useState(false);
  const [commits, setCommits] = useState([]);
  const [env, setEnv] = useState([]);
  const [services, setServices] = useState([]);
  const [migrated, setMigrated] = useState(false);
  const [migrating, setMigrating] = useState(false);
  const [deploy, setDeploy] = useState({ status: 'idle', step: 0, env: null, history: [] });
  const [messages, setMessages] = useState([]);
  const [asking, setAsking] = useState(false);

  // Layout state
  const [view, setView] = useState('code'); // code | database | deploy
  const [rail, setRail] = useState('agents');
  const [bottomTab, setBottomTab] = useState('log');
  const [bottomOpen, setBottomOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(true);
  const [planOpen, setPlanOpen] = useState(false);
  const [table, setTable] = useState(null);

  // `alive` stops the generation on leaving; `started` keeps React's dev
  // double-mount from running it twice.
  const alive = useRef(true);
  const started = useRef(false);
  const generatedAt = useRef(0);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const addLog = useCallback((who, verb, what) => setLog((l) => [...l, { who, verb, what }].slice(-200)), []);
  const print = useCallback((lines, kind = 'out') => setTerm((t) => [...t, ...[].concat(lines).map((text) => ({ kind, text }))].slice(-400)), []);

  const openFile = useCallback((path) => {
    setTabs((t) => (t.includes(path) ? t : [...t, path].slice(-6)));
    setActive(path);
    setView('code');
  }, []);

  // ─── The agents write the project ─────────────────────────────────
  const generate = async (w) => {
    const fast = reduced();
    addLog('blueprint', 'read', `plan “${w.plan.name}” · ${w.plan.pages.length} screens · ${w.plan.dev.endpoints.length} routes`);
    if (w.canvas?.screens?.length) addLog('canvas', 'read', `${w.canvas.screens.length} screens: ${w.canvas.screens.map((s) => s.name).join(', ')}`);
    if (!fast) await sleep(ARCH_MS);
    if (!alive.current) return;
    setPhase('generating');

    const byAgent = w.files.reduce((m, f) => ((m[f.agent] = (m[f.agent] || 0) + 1), m), {});
    const written = {};
    for (let i = 0; i < w.files.length; i++) {
      const f = w.files[i];
      if (!alive.current) return;
      setAgentState((s) => ({ ...s, [f.agent]: 'working' }));
      setOrder((o) => [...o, f.path]);
      if (f.agent !== 'blueprint' || i === 0) {
        setTabs((t) => (t.includes(f.path) ? t : [...t.slice(-2), f.path]));
        setActive(f.path);
      }
      // Type the file in; later files go quicker.
      const total = f.content.length;
      const dur = fast ? 0 : i < 6 ? Math.min(1500, Math.max(500, total * 3)) : 280;
      const frames = Math.max(1, Math.round(dur / 40));
      for (let k = 1; k <= frames; k++) {
        if (!alive.current) return;
        setWriting({ path: f.path, chars: Math.round((total * k) / frames) });
        if (dur) await sleep(40);
      }
      setContents((c) => ({ ...c, [f.path]: f.content }));
      written[f.agent] = (written[f.agent] || 0) + 1;
      if (written[f.agent] === byAgent[f.agent]) setAgentState((s) => ({ ...s, [f.agent]: 'done' }));
      addLog(f.agent, VERBS[f.agent] || 'write', f.path);
    }
    setWriting(null);
    if (!fast) await sleep(300);
    addLog('database', 'migrate', `create tables ${w.plan.dev.entities.map((e) => kebab(e.name)).join(', ')}`);
    addLog('database', 'seed', w.plan.dev.entities.map((e) => e.name.toLowerCase()).join(' · '));
    setMigrated(true);
    addLog('validate', `${w.files.filter((f) => f.agent === 'validation').length * 14} tests passed`, 'types ok · a11y ok');
    const all = Object.fromEntries(w.files.map((f) => [f.path, f.content]));
    const first = { id: hash(), message: 'Initial commit — Blueprint.io plan + Canvas.io design', files: w.files.length, when: now() };
    setContents(all);
    setCommitted(all);
    setCommits([first]);
    generatedAt.current = Date.now();
    setPhase('ready');
    const dash = w.files.find((f) => f.path.startsWith('app/'))?.path || w.files[0].path;
    setTabs([dash, ...w.files.filter((f) => /schema\.prisma|server\/index/.test(f.path)).map((f) => f.path)]);
    setActive(dash);
    setMessages((m) => [...m, { role: 'ai', text: `Build finished: ${w.files.length} files, ${w.plan.dev.entities.length} tables migrated, tests passing. The preview is live on :3000. What would you like to change?` }]);
  };

  // ─── Load the project and either resume or generate ───────────────
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const project = loadProject();
    const w = buildWorkspace(project);
    setWs(w);
    setServices(w.services);
    setTable(w.plan.dev.entities[0]?.name || null);
    const intro = {
      role: 'ai',
      text: `I have the full context for ${w.plan.name}: your prompt, ${w.plan.answers.length} Blueprint.io answers, the plan${w.canvas?.screens?.length ? ` and ${w.canvas.screens.length} Canvas.io screens` : ''}. Ask me for changes — for example “Add a Deals page” — or to explain any file.`,
    };
    setMessages([intro]);
    print([`Aakaar workspace · ${w.slug}`, 'Type "help" for commands.'], 'dim');

    const saved = project?.code;
    if (saved?.generated) {
      setContents(saved.contents);
      setCommitted(saved.committed || saved.contents);
      setOrder(Object.keys(saved.contents));
      setCommits(saved.commits || []);
      setEnv(saved.env || w.env);
      setMigrated(!!saved.migrated);
      setDeploy((d) => ({ ...d, history: saved.deploys || [] }));
      setAgentState(Object.fromEntries(w.agents.map((a) => [a.id, 'done'])));
      setPhase('ready');
      const first = w.files.find((f) => f.path.startsWith('app/'))?.path || w.files[0].path;
      setTabs([first]);
      setActive(first);
      setRail('explorer');
      setLog([{ who: 'workspace', verb: 'resumed', what: `${Object.keys(saved.contents).length} files · ${saved.commits?.length || 0} commits` }]);
      generatedAt.current = saved.generatedAt || 0;
      // The design moved on since the code was written: say so, offer a sync.
      if (w.canvas?.updatedAt && saved.generatedAt && w.canvas.updatedAt > saved.generatedAt) {
        setLog((l) => [...l, { who: 'canvas', verb: 'changed', what: `${w.canvas.screens?.length || 0} screens — ask the assistant to sync` }]);
        setMessages((m) => [...m, { role: 'ai', text: 'Your Canvas.io design changed since the code was written. Say “Sync the canvas” and I’ll update the navigation and project context to match.' }]);
      }
      return;
    }
    setEnv(w.env);
    generate(w);
  }, []);

  // ─── Persist into the project ─────────────────────────────────────
  useEffect(() => {
    if (!ws || phase !== 'ready') return undefined;
    const t = setTimeout(() => {
      saveProject({
        stage: 'code',
        code: { generated: true, generatedAt: generatedAt.current, contents, committed, commits, env, migrated, deploys: deploy.history, updatedAt: Date.now() },
      });
    }, 500);
    return () => clearTimeout(t);
  }, [ws, phase, contents, committed, commits, env, migrated, deploy.history]);

  // ─── Derived ──────────────────────────────────────────────────────
  const changes = useMemo(() => {
    const out = [];
    for (const p of Object.keys(contents)) {
      if (!(p in committed)) out.push({ path: p, kind: 'A' });
      else if (committed[p] !== contents[p]) out.push({ path: p, kind: 'M' });
    }
    for (const p of Object.keys(committed)) if (!(p in contents)) out.push({ path: p, kind: 'D' });
    return phase === 'ready' ? out : [];
  }, [contents, committed, phase]);
  const modified = useMemo(() => new Set(changes.map((c) => c.path)), [changes]);
  const svc = (id) => services.find((s) => s.id === id);
  const webRunning = svc('web')?.running ?? true;
  const apiRunning = svc('api')?.running ?? true;

  // ─── Actions ──────────────────────────────────────────────────────
  const commit = (message) => {
    setCommits((c) => [{ id: hash(), message, files: changes.length, when: now() }, ...c]);
    setCommitted({ ...contents });
    addLog('git', 'commit', message);
  };

  const toggleService = (id) => {
    setServices((list) => list.map((s) => (s.id === id ? { ...s, running: !s.running } : s)));
    const s = svc(id);
    addLog('services', s?.running ? 'stop' : 'start', `${s?.name}${s?.port ? ` :${s.port}` : ''}`);
  };
  const restartService = async (id) => {
    const s = svc(id);
    addLog('services', 'restart', s?.name);
    setServices((list) => list.map((x) => (x.id === id ? { ...x, running: false } : x)));
    await sleep(700);
    setServices((list) => list.map((x) => (x.id === id ? { ...x, running: true } : x)));
  };

  const migrate = async () => {
    setMigrating(true);
    addLog('database', 'migrate', 'prisma migrate dev');
    await sleep(1200);
    setMigrating(false);
    setMigrated(true);
    addLog('database', 'migrated', `${ws.plan.dev.entities.length} tables`);
  };

  const runDeploy = async (envId) => {
    setView('deploy');
    const head = commits[0]?.id || hash();
    setDeploy((d) => ({ ...d, status: 'running', step: 0, env: envId }));
    for (let i = 0; i < PIPELINE.length; i++) {
      if (!alive.current) return;
      setDeploy((d) => ({ ...d, step: i }));
      addLog('deploy', envId, PIPELINE[i]);
      await sleep(reduced() ? 0 : 750);
    }
    setDeploy((d) => ({
      ...d,
      status: 'live',
      step: PIPELINE.length,
      history: [{ id: hash(), env: envId, commit: head, when: now() }, ...d.history.filter((h) => h.env !== envId)],
    }));
    addLog('deploy', 'live', `${envId} · ${head}`);
  };

  // ─── Terminal ─────────────────────────────────────────────────────
  const runCommand = async (raw) => {
    print(raw, 'in');
    const [cmd, ...args] = raw.split(/\s+/);
    const arg = args.join(' ');
    const files = Object.keys(contents);
    const step = async (lines, kind = 'out', ms = 220) => {
      for (const l of lines) {
        await sleep(reduced() ? 0 : ms);
        print(l, kind);
      }
    };
    setTermBusy(true);
    try {
      if (cmd === 'help') {
        print(['ls [dir]            list files', 'cat <file>          show a file', 'git status | log    source control', 'git commit -m "…"   commit changes', 'npm install         install packages', 'npm run dev         start the services', 'npm run build       production build', 'npm test            run the tests', 'npm run db:migrate  migrate the database', 'env                 environment variables', 'deploy              open the deploy view', 'clear               clear the terminal']);
      } else if (cmd === 'clear') {
        setTerm([]);
      } else if (cmd === 'pwd') {
        print(`/workspace/${ws.slug}`);
      } else if (cmd === 'ls') {
        const dir = arg.replace(/\/$/, '');
        const entries = new Set(files.filter((f) => !dir || f.startsWith(`${dir}/`)).map((f) => f.slice(dir ? dir.length + 1 : 0).split('/')[0] + (f.slice(dir ? dir.length + 1 : 0).includes('/') ? '/' : '')));
        print(entries.size ? [...entries].sort().join('   ') : `ls: ${dir}: no such directory`, entries.size ? 'out' : 'err');
      } else if (cmd === 'cat') {
        if (contents[arg] == null) print(`cat: ${arg || '(no file)'}: no such file`, 'err');
        else print(contents[arg].split('\n').slice(0, 60));
      } else if (cmd === 'git') {
        if (args[0] === 'status') {
          print([`On branch main`, ...(changes.length ? changes.map((c) => `  ${c.kind === 'M' ? 'modified:' : c.kind === 'A' ? 'new file:' : 'deleted: '}  ${c.path}`) : ['nothing to commit, working tree clean'])]);
        } else if (args[0] === 'log') {
          print(commits.map((c) => `${c.id}  ${c.message}  (${c.when})`));
        } else if (args[0] === 'commit') {
          const m = raw.match(/-m\s+["']?(.+?)["']?$/);
          if (!changes.length) print('nothing to commit, working tree clean');
          else {
            commit(m ? m[1] : `Update ${changes.length} files`);
            print(`[main ${hash()}] ${m ? m[1] : 'Update'} — ${changes.length} files changed`, 'ok');
          }
        } else print(`git: '${args[0] || ''}' is not supported here — try status, log or commit`, 'err');
      } else if (cmd === 'npm' || cmd === 'npx') {
        const sub = args.join(' ');
        if (sub === 'install' || sub === 'i') {
          await step(['resolving dependencies…', `added ${240 + ws.plan.dev.dependencies.length * 17} packages in 6s`]);
          print('✓ dependencies installed', 'ok');
        } else if (sub === 'run dev') {
          await step(['> next dev -p 3000 & tsx server/index.ts', '▲ Next.js ready on http://localhost:3000', `API listening on :4000 (${ws.plan.dev.endpoints.length} routes)`]);
          setServices((list) => list.map((s) => ({ ...s, running: true })));
          print('✓ all services running', 'ok');
        } else if (sub === 'run build') {
          await step(['> next build', 'Creating an optimized production build…', `✓ Compiled ${Object.keys(contents).filter((f) => f.startsWith('app/')).length} routes`, '✓ Type check passed'], 'out', 300);
          addLog('build', 'next build', 'compiled successfully');
        } else if (sub === 'test' || sub === 'run test') {
          const tests = files.filter((f) => f.startsWith('tests/'));
          await step(['> vitest run'], 'out', 150);
          for (const t of tests) await step([`✓ ${t} (2 tests)`], 'ok', 260);
          print(`Tests  ${tests.length * 2} passed (${tests.length * 2})`, 'ok');
          addLog('validate', 'vitest', `${tests.length * 2} passed`);
        } else if (/db:migrate|prisma migrate/.test(sub)) {
          await step(['Prisma schema loaded from prisma/schema.prisma', `Applying migration \`init\` (${ws.plan.dev.entities.length} tables)`]);
          setMigrated(true);
          print('✓ database is now in sync with the schema', 'ok');
        } else print(`npm: unknown script "${sub}" — try install, run dev, run build or test`, 'err');
      } else if (cmd === 'env' || cmd === 'printenv') {
        print(env.map((v) => `${v.key}=${v.secret ? '••••••••' : v.value}`));
      } else if (cmd === 'deploy') {
        setView('deploy');
        print('opened the deploy view', 'dim');
      } else {
        print(`command not found: ${cmd} — type "help"`, 'err');
      }
    } finally {
      setTermBusy(false);
    }
  };

  // ─── Assistant ────────────────────────────────────────────────────
  const ask = async (text) => {
    setMessages((m) => [...m, { role: 'user', text }]);
    setAsking(true);
    await sleep(reduced() ? 0 : 700);
    let reply;
    const t = text.toLowerCase();
    const addPage = text.match(/add (?:an? |the )?(.+?) (?:page|screen)/i);
    if (addPage && phase === 'ready') {
      const name = addPage[1].replace(/\b\w/g, (c) => c.toUpperCase());
      const slug = kebab(name);
      const path = `app/(dashboard)/${slug}/page.tsx`;
      const code = [`// ${path} — added by the AI assistant`, `export default function ${name.replace(/[^A-Za-z0-9]/g, '')}Page() {`, '  return (', `    <Page title="${name}">`, `      <DataTable resource="${slug}" searchable sortable />`, '    </Page>', '  );', '}', ''].join('\n');
      setContents((c) => {
        const next = { ...c, [path]: code };
        const side = 'components/shell/Sidebar.tsx';
        if (next[side] && !next[side].includes(`href: "/${slug}"`)) next[side] = next[side].replace('\n];', `\n  { label: "${name}", href: "/${slug}" },\n];`);
        return next;
      });
      setOrder((o) => (o.includes(path) ? o : [...o, path]));
      openFile(path);
      addLog('assistant', 'create', path);
      reply = `Added ${path} with a searchable table, and linked “${name}” in the sidebar. It shows up under Source control, ready to commit.`;
    } else if (/sync|canvas|design/.test(t) && phase === 'ready') {
      const fresh = buildWorkspace(loadProject());
      const synced = ['components/shell/Sidebar.tsx', 'aakaar.context.json', 'README.md'].filter((p) => fresh.files.some((f) => f.path === p));
      setContents((c) => {
        const next = { ...c, ...Object.fromEntries(fresh.files.filter((f) => synced.includes(f.path)).map((f) => [f.path, f.content])) };
        // Keep sidebar links added here in Code (e.g. by the assistant).
        const side = 'components/shell/Sidebar.tsx';
        const kept = (c[side] || '').split('\n').filter((l) => /^\s+\{ label: ".+", href: ".+" \},$/.test(l) && !next[side].includes(l.match(/href: "[^"]+"/)[0]));
        if (kept.length) next[side] = next[side].replace('\n];', `\n${kept.join('\n')}\n];`);
        return next;
      });
      generatedAt.current = Date.now();
      addLog('canvas', 'sync', synced.join(', '));
      reply = `Synced with Canvas.io: ${fresh.canvas?.screens?.length || 0} screens. Updated ${synced.join(', ')} — review the diff under Source control.`;
    } else if (/explain|what does|this file/.test(t)) {
      const f = ws.files.find((x) => x.path === active);
      reply = active
        ? `${active} — ${(contents[active] || '').split('\n').length} lines, written by the ${f?.agent || 'assistant'} ${f?.agent === 'validation' ? 'step' : 'agent'}. ${
            /schema\.prisma/.test(active)
              ? `It defines the ${ws.plan.dev.entities.length} tables from the plan and how they connect.`
              : /server\/routes/.test(active)
                ? 'It holds the API handlers for this module; each checks the session, validates input and talks to the database through Prisma.'
                : /page\.tsx/.test(active)
                  ? 'It is a screen from the plan, laid out the way the Canvas.io design shows it.'
                  : /test/.test(active)
                    ? 'It tests the API routes for this record type.'
                    : 'It is part of the project set-up.'
          }`
        : 'Open a file and ask again — I’ll walk you through it.';
    } else if (/schema|database|table/.test(t)) {
      setView('database');
      setRail('database');
      reply = `The database has ${ws.plan.dev.entities.length} tables: ${ws.plan.dev.entities.map((e) => `${e.name} (${e.fields.length} columns)`).join(', ')}. I opened the Database view.`;
    } else if (/test/.test(t)) {
      setBottomOpen(true);
      setBottomTab('terminal');
      runCommand('npm test');
      reply = 'Running the tests in the terminal now.';
    } else if (/api|route|endpoint/.test(t)) {
      setRail('api');
      reply = `${ws.plan.dev.endpoints.length} API routes, for example ${ws.plan.dev.endpoints.slice(0, 4).map((e) => `${e.method} ${e.path}`).join(', ')}. They’re listed in the API panel, where you can send test requests.`;
    } else if (/deploy|launch|ship/.test(t)) {
      setView('deploy');
      reply = 'Opened Build & deploy. Pick an environment — preview, staging or production.';
    } else {
      reply = 'I can add pages or screens, explain the open file, show the schema or the API, run the tests, or get a deploy going. Try “Add a Deals page”.';
    }
    setMessages((m) => [...m, { role: 'ai', text: reply }]);
    setAsking(false);
  };

  // ─── Render ───────────────────────────────────────────────────────
  if (!ws) return <div className={styles.root} />;

  const frontendDone = agentState.frontend === 'done';
  const components = ws.plan.dev.components;
  const writtenFrontend = order.filter((p) => ws.files.find((f) => f.path === p)?.agent === 'frontend').length;
  const totalFrontend = ws.files.filter((f) => f.agent === 'frontend').length || 1;
  const componentsDone = phase === 'ready' || frontendDone ? components.length : Math.floor((writtenFrontend / totalFrontend) * components.length);
  const stagesDone = phase === 'ready' ? STAGES.length : phase === 'architecture' ? 1 : Math.min(STAGES.length - 1, 1 + Object.values(agentState).filter((s) => s === 'done').length);
  const editorPath = writing?.path || active;
  const editorContent = writing ? ws.files.find((f) => f.path === writing.path)?.content || '' : contents[active] ?? '';
  const crumb = view === 'code' ? (phase === 'architecture' ? 'architecture' : editorPath || '') : view;

  return (
    <div className={styles.root}>
      <div className={styles.glow} aria-hidden="true" />

      {/* ─── Top bar ─── */}
      <header className={styles.topbar}>
        <Link href="/" className={styles.brand} aria-label="Aakaar.io home">
          <span className={styles.wordmark}>
            <LogoMark />
            <span>
              akaar<span className={styles.io}>.io</span>
            </span>
          </span>
        </Link>

        <nav className={styles.tabs} aria-label="Workspace">
          <button type="button" className={styles.tab} onClick={() => router.push('/editor')} title="Back to Canvas.io">
            Design
          </button>
          {[
            ['code', 'Code'],
            ['database', 'Database'],
            ['deploy', 'Deploy'],
          ].map(([id, label]) => (
            <button key={id} type="button" className={`${styles.tab} ${view === id ? styles.tabActive : ''}`} aria-current={view === id ? 'page' : undefined} onClick={() => setView(id)}>
              {label}
            </button>
          ))}
        </nav>

        <div className={styles.topRight}>
          <button type="button" className={styles.topBtn} onClick={() => setPlanOpen(true)} title="The Blueprint.io plan">
            <FileText size={14} /> Plan
          </button>
          <span className={styles.branch}>
            <GitBranch size={12} /> main{changes.length ? ` · ${changes.length}` : ''}
          </span>
          <button
            type="button"
            className={styles.topBtnAccent}
            onClick={() => {
              setBottomOpen(true);
              setBottomTab('terminal');
              runCommand('npm run dev');
            }}
            disabled={phase !== 'ready' || termBusy}
          >
            <Play size={13} /> Run
          </button>
          <Link href="/login" className={styles.signIn}>
            <LogIn size={14} /> Sign In
          </Link>
        </div>
      </header>

      <main className={`${styles.shell} ${rightOpen ? '' : styles.shellNoRight}`}>
        {/* ─── Activity bar ─── */}
        <nav className={styles.rail} aria-label="Tools">
          {RAIL.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              className={styles.railBtn}
              data-active={rail === id ? 'true' : 'false'}
              onClick={() => {
                setRail(id);
                if (id === 'database') setView('database');
              }}
              aria-label={label}
              title={label}
            >
              <Icon size={18} />
              {id === 'git' && changes.length > 0 && <i className={styles.railBadge}>{changes.length}</i>}
            </button>
          ))}
        </nav>

        {/* ─── Side panel ─── */}
        <aside className={`${styles.panel} ${styles.side}`}>
          {rail === 'agents' && <AgentsPanel ws={ws} agentState={agentState} phase={phase} deploy={deploy} />}
          {rail === 'explorer' && <ExplorerPanel ws={ws} paths={order} active={active} onOpen={openFile} modified={modified} />}
          {rail === 'git' && <GitPanel changes={changes} commits={commits} onCommit={commit} onOpen={openFile} branch="main" />}
          {rail === 'database' && <DatabasePanel plan={ws.plan} selected={table} onSelect={(n) => (setTable(n), setView('database'))} migrated={migrated} />}
          {rail === 'api' && <ApiPanel plan={ws.plan} running={apiRunning} onLog={(line) => addLog('api', 'request', line)} />}
          {rail === 'env' && <EnvPanel env={env} onChange={setEnv} />}
          {rail === 'run' && <ServicesPanel services={services} onToggle={toggleService} onRestart={restartService} />}
        </aside>

        {/* ─── Centre ─── */}
        <section className={`${styles.panel} ${styles.work}`}>
          <div className={styles.workHead}>
            <p className={styles.crumbs}>
              <strong>{ws.slug}</strong>
              <span className={styles.crumbSep}>/</span>
              {crumb}
            </p>
            <span className={styles.activeBadge}>
              <span className={phase === 'ready' ? styles.dotOk : styles.pulse} />
              {phase === 'ready' ? 'BUILD READY' : 'AGENTS ACTIVE'}
            </span>
          </div>

          <div className={styles.workBody}>
            {view === 'code' && phase === 'architecture' && <Architecture plan={ws.plan} />}

            {view === 'code' && phase !== 'architecture' && (
              <div className={styles.workGrid}>
                <CodeEditor
                  tabs={writing && !tabs.includes(writing.path) ? [...tabs, writing.path] : tabs}
                  active={editorPath}
                  onSelect={(p) => !writing && setActive(p)}
                  onClose={(p) => {
                    const next = tabs.filter((x) => x !== p);
                    setTabs(next);
                    if (active === p) setActive(next[next.length - 1] || null);
                  }}
                  content={editorContent}
                  writing={writing ? writing.chars : null}
                  onChange={(v) => setContents((c) => ({ ...c, [active]: v }))}
                  modified={modified}
                />
                <div className={styles.rightCol}>
                  <Preview plan={ws.plan} running={webRunning} ready={frontendDone || phase === 'ready'} onStart={() => toggleService('web')} />
                  <div className={styles.components}>
                    <div className={styles.sectionHead}>
                      <span>GENERATED COMPONENTS</span>
                      <span>LIVE PREVIEW ↑</span>
                    </div>
                    <ul className={styles.componentGrid}>
                      {components.map((c, i) => (
                        <li key={c} className={`${styles.component} ${i < componentsDone ? styles.componentDone : ''}`}>
                          <StatusDot done={i < componentsDone} />
                          {c}
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              </div>
            )}

            {view === 'database' && <DatabaseView plan={ws.plan} selected={table} onSelect={setTable} migrated={migrated} migrating={migrating} onMigrate={migrate} />}
            {view === 'deploy' && <DeployView plan={ws.plan} deploy={deploy} onDeploy={runDeploy} ready={phase === 'ready'} />}
          </div>

          {/* ─── Bottom panel ─── */}
          <div className={`${styles.bottom} ${bottomOpen ? '' : styles.bottomClosed}`}>
            <div className={styles.bottomTabs} role="tablist">
              {[
                ['terminal', 'Terminal'],
                ['log', 'Build log'],
                ['problems', 'Problems'],
              ].map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={bottomTab === id}
                  onClick={() => {
                    setBottomTab(id);
                    setBottomOpen(true);
                  }}
                >
                  {label}
                  {id === 'problems' && <i>0</i>}
                </button>
              ))}
              <div className={styles.stagesInline}>
                {STAGES.map((s, i) => (
                  <span key={s} className={`${styles.stage} ${i < stagesDone ? styles.stageDone : ''}`}>
                    <StatusDot done={i < stagesDone} />
                    {s}
                  </span>
                ))}
              </div>
              <button type="button" className={styles.iconBtn} onClick={() => setBottomOpen((o) => !o)} aria-label={bottomOpen ? 'Collapse panel' : 'Expand panel'}>
                {bottomOpen ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
              </button>
            </div>
            {bottomOpen && (
              <div className={styles.bottomBody} data-scroll>
                {bottomTab === 'terminal' && <Terminal lines={term} prompt={`~/${ws.slug} (main) $`} onCommand={runCommand} busy={termBusy || phase !== 'ready'} />}
                {bottomTab === 'log' && (
                  <div className={styles.logLines}>
                    {log.map((l, i) => (
                      <p key={i} className={styles.logLine}>
                        <span className={styles.logWho}>{l.who}</span>
                        <span className={styles.logSep}>›</span>
                        <span className={styles.logVerb}>{l.verb}</span>
                        <span className={styles.logWhat}>{l.what}</span>
                      </p>
                    ))}
                  </div>
                )}
                {bottomTab === 'problems' && <p className={styles.sideEmpty}>No problems — types, lint and tests are clean.</p>}
              </div>
            )}
          </div>
        </section>

        {/* ─── Right ─── */}
        {rightOpen ? (
          <RightPanel ws={ws} messages={messages} onAsk={ask} busy={asking} onOpenPlan={() => setPlanOpen(true)} onOpenCanvas={() => router.push('/editor')} onHide={() => setRightOpen(false)} />
        ) : (
          <button type="button" className={styles.panelToggle} onClick={() => setRightOpen(true)} aria-label="Show assistant">
            <PanelRightOpen size={16} />
          </button>
        )}
      </main>

      <PlanSheet plan={ws.plan} open={planOpen} onClose={() => setPlanOpen(false)} />
    </div>
  );
}
