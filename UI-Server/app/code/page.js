'use client';

/**
 * Code — the last stage of the workflow, and a developer environment.
 * ----------------------------------------
 * Landing → Build.io → Blueprint.io (questions → analysis → plan)
 *   → Canvas.io (visual design) → Code
 *
 * Opens on the project context (lib/project.js), never on an empty state, in
 * the Builder (BuilderShell): the architecture the plan describes, then the
 * agents write the project — frontend, backend, database schema and tests —
 * file by file, shaped by the plan and the Canvas.io screens, beside a live
 * preview. The IDE pill in the top bar opens the full editor on that code:
 *
 *   top bar       brand · project · branch · search / command palette (Ctrl K)
 *                 · Run · Deploy · account
 *   activity bar  Explorer · Search · Source control · Agents · Database ·
 *                 API · Environment · Services · Settings
 *   editor        tabs (drag, close, context menu) · breadcrumbs · split view
 *                 · syntax colours · find/replace · minimap · git gutter ·
 *                 error squiggles · live preview
 *   bottom        Terminal · Build log · Problems
 *   right         AI assistant · Context (prompt → plan → canvas → requirements)
 *   status bar    branch · save state · problems · Ln/Col · indent · language
 *
 * Panels resize by dragging their edges; sizes and editor preferences are
 * remembered. Edits, commits, env vars, the migration and deploys are saved
 * back into the project, so leaving for Canvas.io and coming back resumes here.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Bot, ChevronDown, Columns2, Database, Download, Ellipsis, FileText, Files, GitBranch, KeyRound, Maximize2, Minimize2, Moon, PanelLeftOpen, PanelRightClose, PanelRightOpen, Rocket, Plug, Search as SearchIcon, Server, Settings, Sun, X } from 'lucide-react';
import PlanSheet from '@/components/blueprint/PlanSheet';
import { loadProject, saveProject, ensureProjectId } from '@/lib/project';
import { useProjectDeploys } from './_components/useProjectDeploys';
import { useDeployRun } from '../deployer/_shared/useDeployRun';
import { Confirm } from '../deployer/_shared/DeployUi';
import { kebab } from '@/app/prompt-entry/_components/plan';
import { buildWorkspace } from './_lib/workspace';
import { applyFix, baseName, diagnose, dirName, fixAll, formatText, symbolsOf, template } from './_lib/editor';
import { identifiersOf } from './_lib/complete';
import { usePrefs } from './_lib/prefs';
import { languageLabel, languageOf, LANGUAGES } from './_components/highlight';
import Architecture from './_components/Architecture';
import BuilderShell from './_components/BuilderShell';
import CodeEditor from './_components/CodeEditor';
import CommandPalette from './_components/CommandPalette';
import DiffView from './_components/DiffView';
import EditorTabs from './_components/EditorTabs';
import FileTree from './_components/FileTree';
import { ConfirmDialog, SettingsPanel, ShortcutsDialog } from './_components/Dialogs';
import { DropMenu } from './_components/menus';
import Notifications from './_components/Notifications';
import Preview from './_components/Preview';
import ProblemsPanel from './_components/ProblemsPanel';
import Resizer from './_components/Resizer';
import RightPanel from './_components/RightPanel';
import SearchPanel from './_components/SearchPanel';
import { AgentsPanel, ApiPanel, DatabasePanel, DeployPanel, EnvPanel, GitPanel, ServicesPanel, StatusDot } from './_components/SidePanels';
import StatusBar from './_components/StatusBar';
import Terminal from './_components/Terminal';
import Toasts from './_components/Toasts';
import TopBar from './_components/TopBar';
import { DatabaseView, DeployView } from './_components/Views';
import { FileIcon } from './_components/icons';
import styles from './code.module.css';
import ide from './ide.module.css';

const ARCH_MS = 3400;
const STAGES = ['Blueprint', 'Frontend', 'Backend', 'Database', 'Authentication', 'Testing'];
const VERBS = { blueprint: 'write', frontend: 'generate', backend: 'create', database: 'write schema', validation: 'write test' };
const MAX_TABS = 14;

const RAIL = [
  { id: 'explorer', label: 'Explorer', Icon: Files, key: 'Ctrl+Shift+E' },
  { id: 'search', label: 'Search', Icon: SearchIcon, key: 'Ctrl+Shift+F' },
  { id: 'git', label: 'Source control', Icon: GitBranch, key: 'Ctrl+Shift+G' },
  { id: 'agents', label: 'Agents', Icon: Bot },
  { id: 'database', label: 'Database', Icon: Database },
  { id: 'deploy', label: 'Deploy', Icon: Rocket },
  { id: 'api', label: 'API', Icon: Plug },
  { id: 'env', label: 'Environment', Icon: KeyRound },
  { id: 'run', label: 'Services', Icon: Server },
];

// The palette's commands: id · title · group · shortcut · suggested when the
// box is empty. What each id does lives in exec() in the page.
function buildCommands(mod) {
  const c = (id, title, group, extra = {}) => ({ id, title, group, ...extra });
  return [
    c('mode.builder', 'Open the Builder (architecture, agents and live preview)', 'View', { suggest: true }),
    c('mode.ide', 'Open the IDE', 'View', { suggest: true }),
    c('file.new', 'New File', 'File', { shortcut: 'Alt N', suggest: true }),
    c('file.save', 'Save', 'File', { shortcut: `${mod} S`, suggest: true }),
    c('file.close', 'Close Editor', 'File', { shortcut: 'Alt W' }),
    c('file.closeAll', 'Close All Editors', 'File'),
    c('file.download', 'Download File', 'File'),
    c('file.copyPath', 'Copy Path of Active File', 'File'),
    c('file.reveal', 'Reveal Active File in Explorer', 'File'),
    c('edit.find', 'Find in File', 'Edit', { shortcut: `${mod} F` }),
    c('edit.replace', 'Replace in File', 'Edit', { shortcut: `${mod} H` }),
    c('edit.goto', 'Go to Line…', 'Edit', { shortcut: `${mod} G`, suggest: true }),
    c('edit.format', 'Format Document', 'Edit', { shortcut: 'Alt ⇧ F', suggest: true }),
    c('edit.searchAll', 'Search in All Files', 'Edit', { shortcut: `${mod} ⇧ F`, suggest: true }),
    c('edit.suggest', 'Trigger Suggestions', 'Edit', { shortcut: `${mod} Space` }),
    c('edit.fixAll', 'Fix All Quick Fixes in File', 'Edit'),
    c('diff.commit', 'Compare Active File with Last Commit', 'Git', { suggest: true }),
    c('view.notifications', 'Show Notifications', 'View'),
    c('notifications.clear', 'Clear Notifications', 'View'),
    c('view.sidebar', 'Toggle Sidebar', 'View', { shortcut: `${mod} B` }),
    c('view.bottom', 'Toggle Bottom Panel', 'View', { shortcut: `${mod} J` }),
    c('view.terminal', 'Toggle Terminal', 'View', { shortcut: `${mod} \``, suggest: true }),
    c('view.assistant', 'Toggle AI Assistant', 'View', { shortcut: `${mod} ⇧ A`, suggest: true }),
    c('view.preview', 'Toggle Live Preview', 'View'),
    c('view.minimap', 'Toggle Minimap', 'View'),
    c('view.breadcrumbs', 'Toggle Breadcrumbs', 'View'),
    c('view.focus', 'Toggle Focus Mode', 'View', { shortcut: `${mod} ⇧ M` }),
    c('view.split', 'Split Editor', 'View'),
    c('view.theme', 'Switch Editor Theme (Dark / Light)', 'View'),
    c('view.zoomIn', 'Zoom In (Font Size)', 'View', { shortcut: `${mod} +` }),
    c('view.zoomOut', 'Zoom Out (Font Size)', 'View', { shortcut: `${mod} −` }),
    c('go.explorer', 'Show Explorer', 'Go', { shortcut: `${mod} ⇧ E` }),
    c('go.git', 'Show Source Control', 'Go', { shortcut: `${mod} ⇧ G` }),
    c('go.agents', 'Show Agents', 'Go'),
    c('go.api', 'Show API Routes', 'Go'),
    c('go.env', 'Show Environment Variables', 'Go'),
    c('go.services', 'Show Services', 'Go'),
    c('go.problems', 'Show Problems', 'Go', { shortcut: `${mod} ⇧ X` }),
    c('go.log', 'Show Build Log', 'Go'),
    c('go.database', 'Open Database View', 'Go'),
    c('go.deploy', 'Open Build & Deploy', 'Go'),
    c('go.code', 'Back to the Code View', 'Go'),
    c('run.dev', 'Run: Start Dev Servers', 'Run', { suggest: true }),
    c('run.test', 'Run: Tests', 'Run', { suggest: true }),
    c('run.build', 'Run: Production Build', 'Run'),
    c('run.migrate', 'Run: Migrate Database', 'Run'),
    c('deploy.preview', 'Deploy to Preview', 'Deploy'),
    c('deploy.staging', 'Deploy to Staging', 'Deploy'),
    c('deploy.production', 'Deploy to Production', 'Deploy'),
    c('ai.explain', 'Ask AI to Explain This File', 'AI'),
    c('project.plan', 'Open Blueprint Plan', 'Project'),
    c('project.design', 'Edit Design in Canvas.io', 'Project'),
    c('help.settings', 'Preferences: Open Settings', 'Help', { shortcut: `${mod} ,` }),
    c('help.shortcuts', 'Help: Keyboard Shortcuts', 'Help', { shortcut: `${mod} ⇧ /` }),
  ];
}

const WORDS_CACHE = new Map();
const SYM_CACHE = new Map();
// Per-file caches so only the file you're typing in is re-scanned.
function cachedBy(cache, path, text, key, compute) {
  const hit = cache.get(path);
  if (hit && hit.text === text && hit.key === key) return hit.v;
  const v = compute();
  cache.set(path, { text, key, v });
  return v;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const now = () => new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const hash = () => Math.random().toString(16).slice(2, 9);
const reduced = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const isMac = () => typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

// Diagnostics per file, recomputed only when that file's text or language
// changes (typing in one file never re-lints the others).
const DIAG_CACHE = new Map();
function diagnoseCached(path, text, lang) {
  const hit = DIAG_CACHE.get(path);
  if (hit && hit.text === text && hit.lang === lang) return hit.d;
  const d = diagnose(text, lang);
  DIAG_CACHE.set(path, { text, lang, d });
  return d;
}

export default function CodePage() {
  const router = useRouter();
  const [ws, setWs] = useState(null);
  const [prefs, updatePrefs] = usePrefs();
  const mod = useMemo(() => (isMac() ? '⌘' : 'Ctrl'), []);

  // Workspace state
  const [contents, setContents] = useState({});
  const [saved, setSaved] = useState({}); // what the project holds (auto save, or Ctrl+S)
  const [committed, setCommitted] = useState({});
  const [order, setOrder] = useState([]);
  const [folders, setFolders] = useState(() => new Set());
  const [phase, setPhase] = useState('architecture'); // architecture | generating | ready
  const [writing, setWriting] = useState(null); // { path, chars }
  const [agentState, setAgentState] = useState({});
  const [tabs, setTabs] = useState([]);
  const [active, setActive] = useState(null);
  const [splitPath, setSplitPath] = useState(null);
  const [focusPane, setFocusPane] = useState('a');
  const [recent, setRecent] = useState([]);
  const [langOverride, setLangOverride] = useState({});
  const [cursor, setCursor] = useState({ line: 1, col: 1, len: 0 });
  const [jump, setJump] = useState(null); // { path, line, col, n }
  const [reveal, setReveal] = useState(null); // { path, n } — explorer
  const [log, setLog] = useState([]);
  const [term, setTerm] = useState([]);
  const [termBusy, setTermBusy] = useState(false);
  const [commits, setCommits] = useState([]);
  const [env, setEnv] = useState([]);
  const [services, setServices] = useState([]);
  const [migrated, setMigrated] = useState(false);
  const [migrating, setMigrating] = useState(false);
  // Real deployments of this project (Site Host engine); deploying itself runs in Deployer.io.
  const deploy = useProjectDeploys();
  const [confirmDeploy, setConfirmDeploy] = useState(null);
  const [messages, setMessages] = useState([]);
  const [asking, setAsking] = useState(false);

  // Layout state
  const [mode, setMode] = useState('builder'); // builder (agents build page) | ide (full editor)
  const [view, setView] = useState('code'); // code | database | deploy | diff
  const [rail, setRail] = useState('agents');
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [bottomTab, setBottomTab] = useState('log');
  const [bottomOpen, setBottomOpen] = useState(true);
  const [bottomMax, setBottomMax] = useState(false);
  const [rightOpen, setRightOpen] = useState(true);
  const [editorFull, setEditorFull] = useState(false);
  const [planOpen, setPlanOpen] = useState(false);
  const [table, setTable] = useState(null);
  const [palette, setPalette] = useState({ open: false, initial: '' });
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [dialog, setDialog] = useState(null);
  const [toasts, setToasts] = useState([]);
  const [notes, setNotes] = useState([]); // everything the toasts said, newest first
  const [unread, setUnread] = useState(0);
  const [notesOpen, setNotesOpen] = useState(false);
  const [diffTarget, setDiffTarget] = useState(null); // { path, kind: 'commit' | 'history', index }
  const [history, setHistory] = useState({}); // path → saved versions (this session)
  const [searchSeed, setSearchSeed] = useState(null);
  const [edCmd, setEdCmd] = useState(null); // a command for the focused editor pane
  const [savePending, setSavePending] = useState(false);

  // ?view=deploy (the Deployer entry route) opens this Builder straight on the
  // Deploy tab. Read on the client so the static export stays deployable.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('view') !== 'deploy') return;
    setMode('builder');
    setView('deploy');
    setRail('deploy');
    setBottomTab('log');
  }, []);

  const full = editorFull && view === 'code' && phase !== 'architecture';

  // `alive` stops the generation on leaving; `started` keeps React's dev
  // double-mount from running it twice.
  const alive = useRef(true);
  const started = useRef(false);
  const generatedAt = useRef(0);
  const [views] = useState(() => new Map()); // per-file scroll and caret
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const addLog = useCallback((who, verb, what) => setLog((l) => [...l, { who, verb, what }].slice(-200)), []);
  const print = useCallback((lines, kind = 'out') => setTerm((t) => [...t, ...[].concat(lines).map((text) => ({ kind, text }))].slice(-400)), []);

  const toast = useCallback((text, kind = 'ok') => {
    const id = hash();
    setToasts((t) => [...t.slice(-3), { id, text, kind }]);
    setNotes((n) => [{ id, text, kind, at: Date.now() }, ...n].slice(0, 40));
    setUnread((u) => u + 1);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3200);
  }, []);
  const deployRun = useDeployRun({
    onSettled: (dep) => {
      addLog('deploy', dep.status.toLowerCase(), dep.url || dep.env);
      toast(dep.status === 'LIVE' ? `Live on ${dep.env}` : dep.status === 'FAILED' ? 'Deployment didn’t go live — see the log' : `Deployment ${dep.status.toLowerCase()}`, dep.status === 'FAILED' ? 'error' : 'ok');
      deploy.refresh();
    },
    onError: (err) => toast(err.message, 'error'),
  });

  // ─── Files ────────────────────────────────────────────────────────
  const openFile = useCallback((path, opts = {}) => {
    setTabs((t) => (t.includes(path) ? t : [...t, path].slice(-MAX_TABS)));
    setActive(path);
    setView('code');
    setFocusPane('a');
    setRecent((r) => [path, ...r.filter((x) => x !== path)].slice(0, 14));
    if (opts.line) setJump((j) => ({ path, line: opts.line, col: opts.col || 1, n: (j?.n || 0) + 1 }));
  }, []);

  const closeTab = useCallback((path) => {
    setTabs((t) => {
      const next = t.filter((x) => x !== path);
      setActive((a) => (a === path ? next[Math.min(t.indexOf(path), next.length - 1)] || null : a));
      return next;
    });
    setSplitPath((s) => (s === path ? null : s));
  }, []);

  const tabAction = (action, path) => {
    if (action === 'closeOthers') {
      setTabs([path]);
      setActive(path);
    } else if (action === 'closeRight') {
      setTabs((t) => t.slice(0, t.indexOf(path) + 1));
      setActive((a) => (tabs.indexOf(a) > tabs.indexOf(path) ? path : a));
    } else if (action === 'closeAll') {
      setTabs([]);
      setActive(null);
      setSplitPath(null);
    } else if (action === 'split') openSide(path);
    else if (action === 'reveal') revealInExplorer(path);
    else if (action === 'compare') openDiff(path);
    else if (action === 'copyPath') copyText(`${ws.slug}/${path}`, 'Path copied');
    else if (action === 'copyRelative') copyText(path, 'Path copied');
  };

  const openSide = (path) => {
    setSplitPath(path);
    setTabs((t) => (t.includes(path) ? t : [...t, path].slice(-MAX_TABS)));
    setView('code');
    setFocusPane('b');
  };
  const revealInExplorer = (path) => {
    setRail('explorer');
    setSidebarOpen(true);
    setReveal((r) => ({ path, n: (r?.n || 0) + 1 }));
  };
  const copyText = async (text, msg) => {
    try {
      await navigator.clipboard.writeText(text);
      toast(msg);
    } catch {
      toast('Copy is not available in this browser', 'error');
    }
  };

  const setContent = (path, value) => setContents((c) => ({ ...c, [path]: value }));

  const createFile = (path) => {
    if (contents[path] != null) return openFile(path);
    setContents((c) => ({ ...c, [path]: template(path) }));
    setOrder((o) => (o.includes(path) ? o : [...o, path]));
    openFile(path);
    addLog('editor', 'create', path);
    toast(`Created ${baseName(path)}`);
  };
  const createFolder = (path) => {
    setFolders((f) => new Set(f).add(path));
    toast(`Created folder ${baseName(path)}`);
  };
  const renamePath = (from, to) => {
    const map = (p) => (p === from ? to : p.startsWith(`${from}/`) ? to + p.slice(from.length) : p);
    const remap = (o) => Object.fromEntries(Object.entries(o).map(([p, v]) => [map(p), v]));
    setContents(remap);
    setSaved(remap);
    setOrder((o) => o.map(map));
    setTabs((t) => t.map(map));
    setActive((a) => (a ? map(a) : a));
    setSplitPath((s) => (s ? map(s) : s));
    setRecent((r) => r.map(map));
    setLangOverride(remap);
    setFolders((f) => new Set([...f].map(map)));
    addLog('editor', 'rename', `${from} → ${to}`);
    toast(`Moved ${baseName(from)}`);
  };
  const askDelete = (path, isDir) => {
    const count = isDir ? Object.keys(contents).filter((p) => p.startsWith(`${path}/`)).length : 1;
    setDialog({
      title: `Delete ${baseName(path)}?`,
      message: isDir ? `This deletes the folder and the ${count} file${count === 1 ? '' : 's'} in it. Until you commit, you can still restore them from Source control.` : 'The file is removed from the workspace. Until you commit, you can still restore it from Source control.',
      confirmLabel: 'Delete',
      onConfirm: () => {
        const gone = (p) => p === path || p.startsWith(`${path}/`);
        const keep = (o) => Object.fromEntries(Object.entries(o).filter(([p]) => !gone(p)));
        setContents(keep);
        setSaved(keep);
        setOrder((o) => o.filter((p) => !gone(p)));
        setFolders((f) => new Set([...f].filter((p) => !gone(p))));
        setTabs((t) => {
          const next = t.filter((p) => !gone(p));
          setActive((a) => (a && gone(a) ? next[next.length - 1] || null : a));
          return next;
        });
        setSplitPath((s) => (s && gone(s) ? null : s));
        addLog('editor', 'delete', path);
        toast(`Deleted ${baseName(path)}`);
        setDialog(null);
      },
    });
  };
  const duplicateFile = (path) => {
    const dot = baseName(path).lastIndexOf('.');
    const name = baseName(path);
    let copy = '';
    for (let i = 1; ; i++) {
      copy = [dirName(path), dot > 0 ? `${name.slice(0, dot)}-copy${i > 1 ? i : ''}${name.slice(dot)}` : `${name}-copy${i > 1 ? i : ''}`].filter(Boolean).join('/');
      if (contents[copy] == null) break;
    }
    setContents((c) => ({ ...c, [copy]: c[path] }));
    setOrder((o) => [...o, copy]);
    openFile(copy);
    toast(`Duplicated as ${baseName(copy)}`);
  };
  const downloadFile = (path) => {
    const url = URL.createObjectURL(new Blob([contents[path] ?? ''], { type: 'text/plain' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = baseName(path);
    a.click();
    URL.revokeObjectURL(url);
    toast(`Downloaded ${baseName(path)}`);
  };
  const newFilePrompt = () => {
    setRail('explorer');
    setSidebarOpen(true);
    setReveal((r) => ({ path: active || '', n: (r?.n || 0) + 1 }));
    setTimeout(() => document.querySelector('[aria-label="New file"][title]')?.click(), 60);
  };

  // ─── Diff, revert, history, quick fixes ───────────────────────────
  const openDiff = (path, kind = 'commit', index = 0) => {
    setDiffTarget({ path, kind, index });
    setMode('ide');
    setView('diff');
  };
  const askRevert = (path) => {
    const isNew = !(path in committed);
    setDialog({
      title: isNew ? `Delete ${baseName(path)}?` : `Discard changes to ${baseName(path)}?`,
      message: isNew ? 'This file is new since the last commit, so reverting it deletes it.' : 'The file goes back to its last committed version. Your edits to it are lost (the timeline keeps saved versions for this session).',
      confirmLabel: isNew ? 'Delete' : 'Discard changes',
      onConfirm: () => {
        if (isNew) {
          const keep = (o) => Object.fromEntries(Object.entries(o).filter(([p]) => p !== path));
          setContents(keep);
          setSaved(keep);
          setOrder((o) => o.filter((p) => p !== path));
          closeTab(path);
        } else {
          setContents((c) => ({ ...c, [path]: committed[path] }));
          setOrder((o) => (o.includes(path) ? o : [...o, path]));
        }
        addLog('git', 'revert', path);
        toast(isNew ? `Deleted ${baseName(path)}` : `Reverted ${baseName(path)}`);
        setDialog(null);
        setView((v) => (v === 'diff' ? 'code' : v));
      },
    });
  };
  const restoreHistory = (path, index) => {
    const entry = history[path]?.[index];
    if (!entry) return;
    setContents((c) => ({ ...c, [path]: entry.text }));
    toast(`Restored the version from ${new Date(entry.t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`);
    setView((v) => (v === 'diff' ? 'code' : v));
  };
  const applyQuickFix = (path, d) => {
    setContents((c) => (c[path] == null ? c : { ...c, [path]: applyFix(c[path], d) }));
    toast('Applied quick fix');
  };
  const fixAllInFile = (path) => {
    if (!path || contents[path] == null) return;
    const { text, count } = fixAll(contents[path], langOverride[path] || languageOf(path));
    if (!count) return toast('No quick fixes to apply', 'info');
    setContents((c) => ({ ...c, [path]: text }));
    toast(`Applied ${count} quick fix${count === 1 ? '' : 'es'} in ${baseName(path)}`);
  };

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
    setSaved(all);
    setCommitted(all);
    setCommits([first]);
    generatedAt.current = Date.now();
    setPhase('ready');
    const dash = w.files.find((f) => f.path.startsWith('app/'))?.path || w.files[0].path;
    setTabs([dash, ...w.files.filter((f) => /schema\.prisma|server\/index/.test(f.path)).map((f) => f.path)]);
    setActive(dash);
    setRecent([dash, ...w.files.slice(0, 5).map((f) => f.path)].filter((p, i, a) => a.indexOf(p) === i));
    setMessages((m) => [
      ...m,
      { role: 'ai', text: `Build finished: ${w.files.length} files, ${w.plan.dev.entities.length} tables migrated, tests passing. The preview is live on :3000. What would you like to change?` },
    ]);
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
    // a small window starts without the assistant and the live preview docked
    if (window.innerWidth < 1180) setRightOpen(false);
    if (window.innerWidth < 1420) updatePrefs({ previewOpen: false });
    const intro = {
      role: 'ai',
      text: `I have the full context for ${w.plan.name}: your prompt, ${w.plan.answers.length} Blueprint.io answers, the plan${w.canvas?.screens?.length ? ` and ${w.canvas.screens.length} Canvas.io screens` : ''}. Ask me for changes — for example “Add a Deals page” — or to explain any file.`,
    };
    setMessages([intro]);
    print([`Aakaar workspace · ${w.slug}`, 'Type "help" for commands.'], 'dim');

    const saved0 = project?.code;
    if (saved0?.generated) {
      setContents(saved0.contents);
      setSaved(saved0.contents);
      setCommitted(saved0.committed || saved0.contents);
      setOrder(Object.keys(saved0.contents));
      setCommits(saved0.commits || []);
      setEnv(saved0.env || w.env);
      setMigrated(!!saved0.migrated);
      setAgentState(Object.fromEntries(w.agents.map((a) => [a.id, 'done'])));
      setPhase('ready');
      // Pick the first tab from the SAVED session: the fresh workspace may
      // list files that were since renamed or deleted (review bug #6).
      const savedPaths = saved0.openTabs?.filter((p) => p in saved0.contents) || Object.keys(saved0.contents);
      const first = savedPaths.find((p) => p.startsWith('app/')) || savedPaths[0];
      setTabs([first]);
      setActive(first);
      setRecent([first]);
      setLog([{ who: 'workspace', verb: 'resumed', what: `${Object.keys(saved0.contents).length} files · ${saved0.commits?.length || 0} commits` }]);
      generatedAt.current = saved0.generatedAt || 0;
      // The design moved on since the code was written: say so, offer a sync.
      if (w.canvas?.updatedAt && saved0.generatedAt && w.canvas.updatedAt > saved0.generatedAt) {
        setLog((l) => [...l, { who: 'canvas', verb: 'changed', what: `${w.canvas.screens?.length || 0} screens — ask the assistant to sync` }]);
        setMessages((m) => [
          ...m,
          { role: 'ai', text: 'Your Canvas.io design changed since the code was written. Say “Sync the canvas” and I’ll update the navigation and project context to match.' },
        ]);
      }
      return;
    }
    setEnv(w.env);
    generate(w);
  }, []);

  // ─── Saving ───────────────────────────────────────────────────────
  // Auto save follows edits after a pause; with it off, Ctrl+S saves.
  useEffect(() => {
    if (phase !== 'ready' || !prefs.autoSave || contents === saved) return undefined;
    const t = setTimeout(() => setSaved(contents), 900);
    return () => clearTimeout(t);
  }, [contents, saved, phase, prefs.autoSave]);

  useEffect(() => {
    if (!ws || phase !== 'ready') return undefined;
    const t = setTimeout(() => {
      saveProject({
        stage: 'code',
        code: { generated: true, generatedAt: generatedAt.current, contents: saved, committed, commits, env, migrated, updatedAt: Date.now() },
      });
    }, 500);
    return () => clearTimeout(t);
  }, [ws, phase, saved, committed, commits, env, migrated]);

  // Local history: a snapshot each time a file is saved (edits within 45 s
  // of each other share one entry, so the timeline stays readable).
  useEffect(() => {
    if (phase !== 'ready') return;
    const t = Date.now();
    setHistory((h) => {
      let changed = false;
      const next = { ...h };
      for (const [p, text] of Object.entries(saved)) {
        const list = next[p];
        if (!list) {
          next[p] = [{ t, text }];
          changed = true;
        } else if (list[list.length - 1].text !== text) {
          const last = list[list.length - 1];
          next[p] = t - last.t < 45000 && list.length > 1 ? [...list.slice(0, -1), { t, text }] : [...list.slice(-24), { t, text }];
          changed = true;
        }
      }
      return changed ? next : h;
    });
  }, [saved, phase]);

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
  const changeKind = useMemo(() => new Map(changes.filter((c) => c.kind !== 'D').map((c) => [c.path, c.kind])), [changes]);
  const unsaved = useMemo(() => new Set(Object.keys(contents).filter((p) => contents[p] !== saved[p])), [contents, saved]);
  const svc = (id) => services.find((s) => s.id === id);
  const webRunning = svc('web')?.running ?? true;
  const apiRunning = svc('api')?.running ?? true;

  const langOf = useCallback((p) => (p && (langOverride[p] || languageOf(p))) || 'text', [langOverride]);
  const current = focusPane === 'b' && splitPath ? splitPath : active;
  const lang = langOf(current);

  // diagnostics for every file
  const diagnostics = useMemo(() => {
    const out = new Map();
    for (const [p, text] of Object.entries(contents)) out.set(p, diagnoseCached(p, text, langOverride[p] || languageOf(p)));
    for (const p of DIAG_CACHE.keys()) if (!out.has(p)) DIAG_CACHE.delete(p);
    return out;
  }, [contents, langOverride]);
  const problemCount = useMemo(() => {
    const m = new Map();
    for (const [p, d] of diagnostics) {
      const c = { error: 0, warning: 0, info: 0 };
      for (const x of d) c[x.severity]++;
      if (c.error || c.warning) m.set(p, c);
    }
    return m;
  }, [diagnostics]);
  const problemGroups = useMemo(() => [...diagnostics].filter(([, d]) => d.length).map(([path, items]) => ({ path, items })).sort((a, b) => a.path.localeCompare(b.path)), [diagnostics]);
  const totals = useMemo(() => {
    let errors = 0;
    let warnings = 0;
    for (const [, d] of diagnostics) for (const x of d) x.severity === 'error' ? errors++ : x.severity === 'warning' ? warnings++ : 0;
    return { errors, warnings };
  }, [diagnostics]);

  const symbols = useMemo(() => (current && contents[current] != null ? symbolsOf(contents[current], lang) : []), [current, contents, lang]);
  const currentSymbol = useMemo(() => [...symbols].reverse().find((s) => s.line <= cursor.line && s.kind !== 'variable') || null, [symbols, cursor.line]);
  const lineCount = current && contents[current] != null ? contents[current].split('\n').length : 1;
  // words and symbols from the whole project (autocomplete, `#` in the palette)
  const projectWords = useMemo(() => {
    const all = new Set();
    for (const [p, text] of Object.entries(contents)) for (const w of cachedBy(WORDS_CACHE, p, text, '', () => identifiersOf(text))) all.add(w);
    return all;
  }, [contents]);
  const wsSymbols = useMemo(() => {
    const out = [];
    for (const [p, text] of Object.entries(contents)) {
      const l = langOverride[p] || languageOf(p);
      for (const sy of cachedBy(SYM_CACHE, p, text, l, () => symbolsOf(text, l))) if (sy.kind !== 'property' && sy.kind !== 'variable') out.push({ ...sy, path: p });
    }
    return out;
  }, [contents, langOverride]);

  // ─── Actions ──────────────────────────────────────────────────────
  // The editor takes commands as state (like `reveal`): one is for the pane
  // that has focus, and carries a counter so the same one can repeat.
  const sendEd = (name, arg) => setEdCmd((c) => ({ pane: focusPane === 'b' && splitPath ? 'b' : 'a', name, arg, n: (c?.n || 0) + 1, at: Date.now() }));
  const gotoLine = (line) => {
    setView('code');
    sendEd('goto', { line });
  };
  const save = () => {
    if (phase !== 'ready') return;
    if (prefs.formatOnSave && current) {
      setContents((c) => {
        if (c[current] == null) return c;
        const next = formatText(c[current], langOf(current), prefs.tabSize);
        return next === c[current] ? c : { ...c, [current]: next };
      });
    }
    setSavePending(true); // the effect below saves once any format has settled
  };
  useEffect(() => {
    if (!savePending) return;
    setSaved(contents);
    setSavePending(false);
    toast(unsaved.size > 1 ? `Saved ${unsaved.size} files` : current ? `Saved ${baseName(current)}` : 'Saved');
  }, [savePending, contents, unsaved, current, toast]);
  const formatCurrent = () => sendEd('format');
  const zoom = (d) => updatePrefs((p) => ({ fontSize: Math.max(10, Math.min(24, p.fontSize + d)) }));
  const showPanel = (id) => {
    setRail(id);
    setSidebarOpen(true);
    if (id === 'database') setView('database');
    if (id === 'deploy') setView('deploy');
  };
  const showBottom = (tab) => {
    setBottomTab(tab);
    setBottomOpen(true);
  };
  const openSearch = (text) => {
    showPanel('search');
    setSearchSeed({ n: (searchSeed?.n || 0) + 1, text });
  };
  const toggleTerminal = () => {
    if (bottomOpen && bottomTab === 'terminal') setBottomOpen(false);
    else {
      showBottom('terminal');
      setTimeout(() => document.getElementById('term-input')?.focus(), 60);
    }
  };
  const openPalette = (initial = '') => setPalette({ open: true, initial });

  const commit = (message) => {
    setCommits((c) => [{ id: hash(), message, files: changes.length, when: now() }, ...c]);
    setCommitted({ ...contents });
    setSaved(contents);
    addLog('git', 'commit', message);
    toast('Committed to main');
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

  // Deploy this workspace straight from the Deploy tab (Site Host engine).
  // Production asks first; progress, log and result show in the Deploy view.
  const startDeploy = async (envId) => {
    setConfirmDeploy(null);
    addLog('deploy', envId, 'started');
    await deployRun.deploy({
      project_id: ensureProjectId(),
      project_name: ws.plan.name,
      env: envId,
      files: contents,
      commit: (commits[0]?.id || 'workspace').slice(0, 64),
    });
    deploy.refresh();
  };
  const runDeploy = (envId) => {
    setView('deploy');
    if (envId === 'production') {
      setConfirmDeploy({
        title: 'Deploy to production?',
        body: `“${ws.plan.name}” will be published to your public address. The current live version stays available to roll back to.`,
        action: 'Deploy to production',
        onConfirm: () => startDeploy('production'),
      });
    } else startDeploy(envId);
  };
  const rollbackDeploy = (dep) =>
    setConfirmDeploy({
      title: `Roll back ${dep.env}?`,
      body: 'This release is checked again, then becomes live. The current one stays available to switch back to.',
      action: 'Roll back',
      onConfirm: async () => {
        setConfirmDeploy(null);
        await deployRun.rollback(dep);
      },
    });
  const cancelDeploy = (dep) =>
    setConfirmDeploy({
      title: 'Cancel this deployment?',
      body: 'It stops before going live. Your current live site stays as it is.',
      action: 'Cancel deployment',
      danger: true,
      onConfirm: async () => {
        setConfirmDeploy(null);
        await deployRun.cancel(dep);
        deploy.refresh();
      },
    });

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
        print([
          'ls [dir]            list files',
          'cat <file>          show a file',
          'git status | log    source control',
          'git commit -m "…"   commit changes',
          'npm install         install packages',
          'npm run dev         start the services',
          'npm run build       production build',
          'npm test            run the tests',
          'npm run db:migrate  migrate the database',
          'env                 environment variables',
          'deploy              open the deploy view',
          'clear               clear the terminal',
        ]);
      } else if (cmd === 'clear') {
        setTerm([]);
      } else if (cmd === 'pwd') {
        print(`/workspace/${ws.slug}`);
      } else if (cmd === 'ls') {
        const dir = arg.replace(/\/$/, '');
        const entries = new Set(
          files.filter((f) => !dir || f.startsWith(`${dir}/`)).map((f) => f.slice(dir ? dir.length + 1 : 0).split('/')[0] + (f.slice(dir ? dir.length + 1 : 0).includes('/') ? '/' : '')),
        );
        print(entries.size ? [...entries].sort().join('   ') : `ls: ${dir}: no such directory`, entries.size ? 'out' : 'err');
      } else if (cmd === 'cat') {
        if (contents[arg] == null) print(`cat: ${arg || '(no file)'}: no such file`, 'err');
        else print(contents[arg].split('\n').slice(0, 60));
      } else if (cmd === 'git') {
        if (args[0] === 'status') {
          print([
            `On branch main`,
            ...(changes.length ? changes.map((c) => `  ${c.kind === 'M' ? 'modified:' : c.kind === 'A' ? 'new file:' : 'deleted: '}  ${c.path}`) : ['nothing to commit, working tree clean']),
          ]);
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
          await step(
            ['> next build', 'Creating an optimized production build…', `✓ Compiled ${Object.keys(contents).filter((f) => f.startsWith('app/')).length} routes`, '✓ Type check passed'],
            'out',
            300,
          );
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
  const runInTerminal = (cmd) => {
    showBottom('terminal');
    runCommand(cmd);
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
      const code = [
        `// ${path} — added by the AI assistant`,
        `export default function ${name.replace(/[^A-Za-z0-9]/g, '')}Page() {`,
        '  return (',
        `    <Page title="${name}">`,
        `      <DataTable resource="${slug}" searchable sortable />`,
        '    </Page>',
        '  );',
        '}',
        '',
      ].join('\n');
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
      reply = `${ws.plan.dev.endpoints.length} API routes, for example ${ws.plan.dev.endpoints
        .slice(0, 4)
        .map((e) => `${e.method} ${e.path}`)
        .join(', ')}. They’re listed in the API panel, where you can send test requests.`;
    } else if (/deploy|launch|ship/.test(t)) {
      setView('deploy');
      reply = 'Opened Build & deploy. Pick an environment — preview, staging or production.';
    } else if (/problem|error|lint|warning/.test(t)) {
      showBottom('problems');
      reply = totals.errors || totals.warnings ? `There ${totals.errors + totals.warnings === 1 ? 'is' : 'are'} ${totals.errors} error${totals.errors === 1 ? '' : 's'} and ${totals.warnings} warning${totals.warnings === 1 ? '' : 's'} in the workspace — I opened the Problems panel. Click one to jump to it.` : 'No problems found — brackets, imports and JSON are all clean.';
    } else {
      reply = 'I can add pages or screens, explain the open file, show the schema or the API, run the tests, list problems, or get a deploy going. Try “Add a Deals page”.';
    }
    setMessages((m) => [...m, { role: 'ai', text: reply }]);
    setAsking(false);
  };
  const askFromPalette = (text) => {
    setRightOpen(true);
    ask(text);
  };

  // The pill in the top bar: Design · Code (Builder) · IDE · Database · Deploy
  const goPill = (id) => {
    if (id === 'design') return router.push('/editor');
    if (id === 'code') {
      setMode('builder');
      setRail('agents'); // the Builder's side panel is Builder Agents
      return setView('code');
    }
    if (id === 'ide') {
      setMode('ide');
      setView('code');
      setSidebarOpen(true);
      return setRail((r) => (r === 'agents' ? 'explorer' : r));
    }
    setView(id);
    // in the IDE the Database and Deploy pills also open their sidebar panel
    // (the Builder's left panel follows the page by itself)
    if (mode === 'ide' && (id === 'database' || id === 'deploy')) setRail(id);
  };
  const activePill = view === 'database' ? 'database' : view === 'deploy' ? 'deploy' : mode === 'ide' ? 'ide' : 'code';

  // ─── Commands & shortcuts ─────────────────────────────────────────
  // Every command has an id. The palette, the keyboard and the menus all go
  // through exec(id), so there is one place that knows what each one does.
  const exec = (id, arg) => {
    switch (id) {
      case 'palette': return openPalette(arg || '');
      case 'mode.builder': return goPill('code');
      case 'mode.ide': return goPill('ide');
      case 'file.new': return newFilePrompt();
      case 'file.save': return save();
      case 'file.close': return current && closeTab(current);
      case 'file.closeAll': return tabAction('closeAll');
      case 'file.download': return current && downloadFile(current);
      case 'file.copyPath': return current && copyText(`${ws.slug}/${current}`, 'Path copied');
      case 'file.reveal': return current && revealInExplorer(current);
      case 'edit.suggest': return sendEd('suggest');
      case 'edit.fixAll': return fixAllInFile(current);
      case 'diff.commit': return current ? (modified.has(current) ? openDiff(current) : toast('No changes in this file since the last commit', 'info')) : null;
      case 'view.notifications': return (setNotesOpen((o) => !o), setUnread(0));
      case 'notifications.clear': return (setNotes([]), setUnread(0));
      case 'edit.find': return sendEd('find', false);
      case 'edit.replace': return sendEd('find', true);
      case 'edit.goto': return sendEd('gotoPrompt');
      case 'edit.format': return formatCurrent();
      case 'edit.searchAll': return openSearch();
      case 'view.sidebar': return setSidebarOpen((o) => !o);
      case 'view.bottom': return setBottomOpen((o) => !o);
      case 'view.terminal': return toggleTerminal();
      case 'view.assistant': return setRightOpen((o) => !o);
      case 'view.preview': return updatePrefs((p) => ({ previewOpen: !p.previewOpen }));
      case 'view.minimap': return updatePrefs((p) => ({ minimap: !p.minimap }));
      case 'view.breadcrumbs': return updatePrefs((p) => ({ breadcrumbs: !p.breadcrumbs }));
      case 'view.focus': return setEditorFull((f) => !f);
      case 'view.split': return splitPath ? setSplitPath(null) : active && openSide(tabs.find((t) => t !== active) || active);
      case 'view.theme': return updatePrefs((p) => ({ editorTheme: p.editorTheme === 'dark' ? 'light' : 'dark' }));
      case 'view.zoomIn': return zoom(1);
      case 'view.zoomOut': return zoom(-1);
      case 'go.explorer': return showPanel('explorer');
      case 'go.git': return showPanel('git');
      case 'go.agents': return showPanel('agents');
      case 'go.api': return showPanel('api');
      case 'go.env': return showPanel('env');
      case 'go.services': return showPanel('run');
      case 'go.problems': return showBottom('problems');
      case 'go.log': return showBottom('log');
      case 'go.code': return setView('code');
      case 'go.database': return (setView('database'), setRail('database'));
      case 'go.deploy': return (setView('deploy'), setRail('deploy'));
      case 'run.dev': return runInTerminal('npm run dev');
      case 'run.test': return runInTerminal('npm test');
      case 'run.build': return runInTerminal('npm run build');
      case 'run.migrate': return runInTerminal('npm run db:migrate');
      case 'deploy.preview': return runDeploy('preview');
      case 'deploy.staging': return runDeploy('staging');
      case 'deploy.production': return runDeploy('production');
      case 'ai.explain': return askFromPalette('Explain this file');
      case 'project.plan': return setPlanOpen(true);
      case 'project.design': return router.push('/editor');
      case 'help.settings': return setSettingsOpen(true);
      case 'help.shortcuts': return setShortcutsOpen(true);
      default:
    }
  };

  useEffect(() => {
    const on = (e) => {
      const ctrl = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (e.key === 'Escape' && editorFull) return setEditorFull(false);
      if (!ctrl) {
        if (e.altKey && !e.shiftKey && k === 'w') return e.preventDefault(), exec('file.close');
        if (e.altKey && !e.shiftKey && k === 'n') return e.preventDefault(), exec('file.new');
        if (e.altKey && e.shiftKey && k === 'f') return e.preventDefault(), exec('edit.format');
        return;
      }
      if (e.altKey) return;
      const typing = document.activeElement?.matches?.('textarea[aria-label^="Edit"]');
      if (e.shiftKey) {
        if (k === 'p') return e.preventDefault(), exec('palette', '>');
        if (k === 'e') return e.preventDefault(), exec('go.explorer');
        if (k === 'f') return e.preventDefault(), exec('edit.searchAll');
        if (k === 'g') return e.preventDefault(), exec('go.git');
        if (k === 'x') return e.preventDefault(), exec('go.problems');
        if (k === 'm') return e.preventDefault(), exec('view.focus');
        if (k === 'a') return e.preventDefault(), exec('view.assistant');
        if (k === '/' || k === '?') return e.preventDefault(), exec('help.shortcuts');
        return;
      }
      if (k === 'k' || k === 'p') return e.preventDefault(), exec('palette');
      if (k === 'b') return e.preventDefault(), exec('view.sidebar');
      if (k === 'j') return e.preventDefault(), exec('view.bottom');
      if (k === '`') return e.preventDefault(), exec('view.terminal');
      if (k === ',') return e.preventDefault(), exec('help.settings');
      if (k === 's') return e.preventDefault(), exec('file.save');
      if (typing && (k === '=' || k === '+')) return e.preventDefault(), exec('view.zoomIn');
      if (typing && k === '-') return e.preventDefault(), exec('view.zoomOut');
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  });

  const commands = useMemo(() => buildCommands(mod), [mod]);

  // ─── Render ───────────────────────────────────────────────────────
  if (!ws) return <div className={`${styles.root} ${ide.ide}`} />;

  const frontendDone = agentState.frontend === 'done';
  const components = ws.plan.dev.components;
  const writtenFrontend = order.filter((p) => ws.files.find((f) => f.path === p)?.agent === 'frontend').length;
  const totalFrontend = ws.files.filter((f) => f.agent === 'frontend').length || 1;
  const componentsDone = phase === 'ready' || frontendDone ? components.length : Math.floor((writtenFrontend / totalFrontend) * components.length);
  const stagesDone = phase === 'ready' ? STAGES.length : phase === 'architecture' ? 1 : Math.min(STAGES.length - 1, 1 + Object.values(agentState).filter((s) => s === 'done').length);
  const editorPath = writing?.path || active;
  const editorContent = writing ? ws.files.find((f) => f.path === writing.path)?.content || '' : (contents[active] ?? '');
  const filePaths = order.filter((p) => contents[p] != null).concat(Object.keys(contents).filter((p) => !order.includes(p)));
  const running = services.length > 0 && services.every((s) => s.running);
  const saveState = unsaved.size ? (prefs.autoSave ? 'saving' : 'unsaved') : 'saved';
  const splitOn = !!splitPath && !writing && phase !== 'architecture';
  const crumbs = current ? current.split('/') : [];

  const editorProps = (path, pane) => ({
    path,
    content: contents[path] ?? '',
    base: path in committed ? committed[path] : undefined,
    lang: langOf(path),
    prefs,
    diagnostics: diagnostics.get(path) || [],
    onChange: (v) => setContent(path, v),
    onSave: save,
    onCursor: setCursor,
    onFocusPane: () => setFocusPane(pane),
    reveal: jump && jump.path === path ? jump : null,
    onNotify: toast,
    onCommand: (id) => exec(id === 'format' ? 'edit.format' : 'palette'),
    command: edCmd && edCmd.pane === pane ? edCmd : null,
    words: projectWords,
    active: current === path,
    views,
  });

  const sidePanel = (
    <>
              {rail === 'explorer' && (
                <FileTree
                  slug={ws.slug}
                  paths={filePaths}
                  folders={folders}
                  active={active}
                  changeKind={changeKind}
                  problems={problemCount}
                  symbols={symbols}
                  onGoto={gotoLine}
                  building={phase !== 'ready'}
                  reveal={reveal}
                  onOpen={(p) => openFile(p)}
                  onSplit={openSide}
                  onCreate={(p, kind) => (kind === 'dir' ? createFolder(p) : createFile(p))}
                  onRename={renamePath}
                  onDelete={askDelete}
                  onDuplicate={duplicateFile}
                  onDownload={downloadFile}
                  onCopy={copyText}
                  onRefresh={() => toast('Explorer refreshed', 'info')}
                  tabs={tabs}
                  unsaved={unsaved}
                  onCloseTab={closeTab}
                  timeline={active && history[active] ? history[active].map((e, i) => ({ ...e, i })).reverse() : []}
                  onCompareHistory={(i) => openDiff(active, 'history', i)}
                  onRestoreHistory={(i) => restoreHistory(active, i)}
                  onCompareCommit={(p) => openDiff(p)}
                />
              )}
              {rail === 'search' && (
                <SearchPanel
                  contents={contents}
                  seed={searchSeed}
                  onOpen={(p, line, col) => openFile(p, { line, col })}
                  onNotify={toast}
                  onReplace={(changed) => setContents((c) => ({ ...c, ...changed }))}
                />
              )}
              {rail === 'git' && (
                <div className={`${styles.side} ${ide.sideScroll}`}>
                  <GitPanel changes={changes} commits={commits} onCommit={commit} onOpen={(p) => openFile(p)} onDiff={(p) => openDiff(p)} onRevert={askRevert} branch="main" />
                </div>
              )}
              {rail === 'agents' && (
                <div className={`${styles.side} ${ide.sideScroll}`}>
                  <AgentsPanel ws={ws} agentState={agentState} phase={phase} deploy={deploy} />
                </div>
              )}
              {rail === 'database' && (
                <div className={`${styles.side} ${ide.sideScroll}`}>
                  <DatabasePanel plan={ws.plan} selected={table} onSelect={(n) => (setTable(n), setView('database'))} migrated={migrated} />
                </div>
              )}
              {rail === 'api' && (
                <div className={`${styles.side} ${ide.sideScroll}`}>
                  <ApiPanel plan={ws.plan} running={apiRunning} onLog={(line) => addLog('api', 'request', line)} />
                </div>
              )}
              {rail === 'env' && (
                <div className={`${styles.side} ${ide.sideScroll}`}>
                  <EnvPanel env={env} onChange={setEnv} />
                </div>
              )}
              {rail === 'deploy' && (
                <div className={`${styles.side} ${ide.sideScroll}`}>
                  <DeployPanel plan={ws.plan} deploy={deploy} ready={phase === 'ready'} onDeploy={runDeploy} />
                </div>
              )}
              {rail === 'run' && (
                <div className={`${styles.side} ${ide.sideScroll}`}>
                  <ServicesPanel services={services} onToggle={toggleService} onRestart={restartService} />
                </div>
              )}
    </>
  );
  const overlays = (
    <>
      <CommandPalette
        open={palette.open}
        initial={palette.initial}
        onClose={() => {
          setPalette((p) => ({ ...p, open: false }));
          sendEd('focus');
        }}
        files={filePaths}
        recent={recent.filter((p) => contents[p] != null)}
        commands={commands}
        symbols={symbols}
        wsSymbols={wsSymbols}
        lines={lineCount}
        onCommand={(cmd) => exec(cmd.id)}
        onOpenFile={(p) => openFile(p)}
        onOpenAt={(p, line) => openFile(p, { line })}
        onGoto={gotoLine}
        onAsk={askFromPalette}
      />
      {settingsOpen && <SettingsPanel prefs={prefs} update={updatePrefs} onClose={() => setSettingsOpen(false)} />}
      {shortcutsOpen && <ShortcutsDialog mod={mod} onClose={() => setShortcutsOpen(false)} />}
      {dialog && <ConfirmDialog title={dialog.title} message={dialog.message} confirmLabel={dialog.confirmLabel} onConfirm={dialog.onConfirm} onCancel={() => setDialog(null)} />}
      {notesOpen && <Notifications items={notes} onClear={() => (setNotes([]), setUnread(0))} onClose={() => setNotesOpen(false)} />}
      <Toasts items={toasts} />
      <PlanSheet plan={ws.plan} open={planOpen} onClose={() => setPlanOpen(false)} />
    </>
  );

  // The Builder has no tool rail: its left panel follows the page
  const builderSide = (
    <div className={`${styles.side} ${ide.sideScroll}`}>
      {view === 'database' ? (
        <DatabasePanel plan={ws.plan} selected={table} onSelect={(n) => (setTable(n), setView('database'))} migrated={migrated} />
      ) : view === 'deploy' ? (
        <DeployPanel plan={ws.plan} deploy={deploy} ready={phase === 'ready'} onDeploy={runDeploy} />
      ) : (
        <AgentsPanel ws={ws} agentState={agentState} phase={phase} deploy={deploy} />
      )}
    </div>
  );

  // ─── The Builder: what opens after "Continue with Code" ───
  if (mode === 'builder') {
    return (
      <BuilderShell
        c={{
          ws, phase, view, activePill, onPill: goPill, full,
          onPlan: () => setPlanOpen(true),
          changes: changes.length,
          onRun: () => runInTerminal('npm run dev'),
          termBusy,
          rightOpen,
          sidePanel: builderSide,
          editorPath,
          codeTabs: writing && !tabs.includes(writing.path) ? [...tabs, writing.path] : tabs,
          writing,
          onSelectTab: (p) => !writing && setActive(p),
          onCloseTab: closeTab,
          editorContent,
          onEdit: (v) => setContents((c0) => ({ ...c0, [active]: v })),
          modified,
          onToggleFull: () => setEditorFull((f) => !f),
          webRunning,
          frontendDone,
          onToggleWeb: () => toggleService('web'),
          components,
          componentsDone,
          table,
          onSelectTable: setTable,
          migrated,
          migrating,
          onMigrate: migrate,
          deploy,
          deployRun,
          deployFiles: contents,
          onDeploy: runDeploy,
          onRollback: rollbackDeploy,
          onCancelDeploy: cancelDeploy,
          bottomOpen,
          bottomTab,
          onBottomTab: showBottom,
          problemCount: totals.errors + totals.warnings,
          stages: STAGES,
          stagesDone,
          onToggleBottom: () => setBottomOpen((o) => !o),
          term,
          onCommand: runCommand,
          log,
          problemsNode: <ProblemsPanel groups={problemGroups} onOpen={(p, line, col) => { goPill('ide'); openFile(p, { line, col }); }} onFix={applyQuickFix} onFixAll={fixAllInFile} />,
          messages,
          onAsk: ask,
          asking,
          onDesign: () => router.push('/editor'),
          onHideRight: () => setRightOpen(false),
          onShowRight: () => setRightOpen(true),
        }}
      >
        {overlays}
        {confirmDeploy && <Confirm {...confirmDeploy} onCancel={() => setConfirmDeploy(null)} />}
      </BuilderShell>
    );
  }

  const sideLabel = RAIL.find((r) => r.id === rail)?.label;
  const previewOn = prefs.previewOpen && !full;

  return (
    <div className={`${styles.root} ${ide.ide}`} style={{ '--ui-zoom': prefs.uiScale }}>
      <TopBar
        project={ws.plan.name}
        changes={changes.length}
        mod={mod}
        running={running}
        canRun={phase === 'ready' && !termBusy}
        canDeploy={phase === 'ready'}
        onPalette={() => openPalette('')}
        onRun={() => runInTerminal('npm run dev')}
        onDeploy={() => setView('deploy')}
        onPlan={() => setPlanOpen(true)}
        onDesign={() => router.push('/editor')}
        onNewProject={() => router.push('/prompt-entry')}
        onGit={() => showPanel('git')}
        onSignIn={() => router.push('/login')}
        onSettings={() => setSettingsOpen(true)}
        onShortcuts={() => setShortcutsOpen(true)}
        sidebarOpen={sidebarOpen && !full}
        rightOpen={rightOpen && !full}
        onToggleSidebar={() => setSidebarOpen((o) => !o)}
        onToggleRight={() => setRightOpen((o) => !o)}
        onView={(v) => exec(v === 'database' ? 'go.database' : 'go.deploy')}
        pill={activePill}
        onPill={goPill}
        onCollapse={() => goPill('code')}
      />

      <div className={ide.body}>
        {/* ─── Activity bar ─── */}
        {!full && (
          <nav className={ide.rail} aria-label="Tools">
            <div className={ide.railTop}>
              {RAIL.map(({ id, label, Icon, key }) => (
                <button
                  key={id}
                  type="button"
                  className={ide.railBtn}
                  data-active={rail === id && sidebarOpen ? 'true' : 'false'}
                  onClick={() => (rail === id && sidebarOpen && id !== 'database' && id !== 'deploy' ? setSidebarOpen(false) : showPanel(id))}
                  aria-label={label}
                  aria-pressed={rail === id && sidebarOpen}
                  title={key ? `${label} (${key.replace('Ctrl', mod)})` : label}
                >
                  <Icon size={19} strokeWidth={1.7} />
                  {id === 'git' && changes.length > 0 && <i className={ide.railBadge}>{changes.length}</i>}
                </button>
              ))}
            </div>
            <div className={ide.railBottom}>
              <button type="button" className={ide.railBtn} data-settings-trigger data-active={settingsOpen ? 'true' : 'false'} onClick={() => setSettingsOpen((o) => !o)} aria-label="Settings" title={`Settings (${mod} ,)`}>
                <Settings size={18} strokeWidth={1.7} />
              </button>
            </div>
          </nav>
        )}

        {/* ─── Sidebar ─── */}
        {!full && sidebarOpen && (
          <>
            <aside className={ide.sidebar} style={{ width: prefs.sidebarW }} aria-label={sideLabel}>
              {sidePanel}
            </aside>
            <Resizer axis="x" value={prefs.sidebarW} min={190} max={520} onChange={(v) => updatePrefs({ sidebarW: v })} onReset={() => updatePrefs({ sidebarW: 264 })} label="Resize sidebar" />
          </>
        )}

        {/* ─── Main ─── */}
        <div className={ide.main}>
          <div className={ide.stage}>
            {view === 'code' && phase === 'architecture' && (
              <div className={ide.viewPad}>
                <Architecture plan={ws.plan} />
              </div>
            )}

            {view === 'code' && phase !== 'architecture' && (
              <div className={ide.editorRow}>
                <div className={ide.editorGroup}>
                  <EditorTabs
                    tabs={writing && !tabs.includes(writing.path) ? [...tabs, writing.path] : tabs}
                    active={editorPath}
                    onSelect={(p) => !writing && (setActive(p), setFocusPane('a'), setRecent((r) => [p, ...r.filter((x) => x !== p)].slice(0, 14)))}
                    onClose={closeTab}
                    onNew={newFilePrompt}
                    onReorder={(from, to) =>
                      setTabs((t) => {
                        const n = [...t];
                        const [m] = n.splice(from, 1);
                        n.splice(to, 0, m);
                        return n;
                      })
                    }
                    unsaved={unsaved}
                    modified={changeKind}
                    problems={problemCount}
                    onAction={tabAction}
                  >
                    {current && !writing && (
                      <>
                        <DropMenu
                          className={ide.toolLang}
                          label="Language mode"
                          align="right"
                          title="Select language mode"
                          trigger={
                            <>
                              <i className={ide.langChip} data-lang={lang}>{lang === 'ts' ? 'TS' : lang === 'js' ? 'JS' : lang === 'json' ? '{}' : lang === 'md' ? 'M↓' : lang === 'prisma' ? 'P' : lang === 'css' ? '#' : lang === 'env' ? '.env' : 'Tx'}</i>
                              {languageLabel(lang)}
                              <ChevronDown size={12} />
                            </>
                          }
                          items={LANGUAGES.map((l) => ({ label: l.label, checked: l.id === lang, onClick: () => setLangOverride((o) => ({ ...o, [current]: l.id })) }))}
                        />
                        <button type="button" className={ide.toolBtn} onClick={() => exec('view.split')} aria-pressed={splitOn} title="Split editor" aria-label="Split editor">
                          <Columns2 size={15} />
                        </button>
                        <button type="button" className={ide.toolBtn} onClick={() => exec('view.preview')} aria-pressed={prefs.previewOpen} title="Toggle live preview" aria-label="Toggle live preview">
                          {prefs.previewOpen ? <PanelRightClose size={15} /> : <PanelRightOpen size={15} />}
                        </button>
                        <button type="button" className={ide.toolBtn} onClick={() => exec('view.theme')} title={`Editor theme: ${prefs.editorTheme} — click to switch`} aria-label="Switch editor theme">
                          {prefs.editorTheme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
                        </button>
                        <DropMenu
                          className={ide.toolBtn}
                          align="right"
                          label="More actions"
                          title="More actions"
                          aria-label="More actions"
                          trigger={<Ellipsis size={16} />}
                          items={[
                            { label: 'Format document', shortcut: 'Alt ⇧ F', onClick: () => exec('edit.format') },
                            { label: 'Find', shortcut: `${mod} F`, onClick: () => exec('edit.find') },
                            { label: 'Go to line…', shortcut: `${mod} G`, onClick: () => exec('edit.goto') },
                            { divider: true },
                            { label: 'Minimap', checked: prefs.minimap, onClick: () => exec('view.minimap') },
                            { label: 'Breadcrumbs', checked: prefs.breadcrumbs, onClick: () => exec('view.breadcrumbs') },
                            { label: 'Zoom in', shortcut: `${mod} +`, onClick: () => zoom(1) },
                            { label: 'Zoom out', shortcut: `${mod} −`, onClick: () => zoom(-1) },
                            { divider: true },
                            { label: full ? 'Exit focus mode' : 'Focus mode', icon: full ? Minimize2 : Maximize2, shortcut: `${mod} ⇧ M`, onClick: () => exec('view.focus') },
                            { label: 'Copy path', onClick: () => exec('file.copyPath') },
                            { label: 'Download file', icon: Download, onClick: () => exec('file.download') },
                            { label: 'Keyboard shortcuts', onClick: () => exec('help.shortcuts') },
                          ]}
                        />
                      </>
                    )}
                  </EditorTabs>

                  {prefs.breadcrumbs && current && !writing && (
                    <nav className={ide.crumbs} aria-label="Breadcrumbs">
                      <button type="button" onClick={() => revealInExplorer(current)} title="Reveal in Explorer">
                        {ws.slug}
                      </button>
                      {crumbs.map((seg, i) => (
                        <span key={i} className={ide.crumbPart}>
                          <i aria-hidden="true">›</i>
                          {i < crumbs.length - 1 ? (
                            <button type="button" onClick={() => revealInExplorer(crumbs.slice(0, i + 1).join('/'))}>
                              {seg}
                            </button>
                          ) : (
                            <button type="button" className={ide.crumbFile} onClick={() => revealInExplorer(current)}>
                              <FileIcon path={current} size={13} /> {seg}
                            </button>
                          )}
                        </span>
                      ))}
                      {currentSymbol && (
                        <span className={ide.crumbPart}>
                          <i aria-hidden="true">›</i>
                          <button type="button" onClick={() => gotoLine(currentSymbol.line)} title={`${currentSymbol.kind} ${currentSymbol.name}`}>
                            {currentSymbol.name}
                          </button>
                        </span>
                      )}
                    </nav>
                  )}

                  {editorPath ? (
                    <div className={ide.panes}>
                      <div className={ide.pane}>
                        <CodeEditor
                          {...editorProps(editorPath, 'a')}
                          content={editorContent}
                          base={editorPath in committed ? committed[editorPath] : undefined}
                          active={!splitOn || focusPane === 'a'}
                          writing={writing ? writing.chars : null}
                          diagnostics={writing ? [] : diagnostics.get(editorPath) || []}
                        />
                      </div>
                      {splitOn && (
                        <div className={`${ide.pane} ${ide.paneSplit}`}>
                          <div className={ide.paneHead}>
                            <DropMenu
                              className={ide.paneFile}
                              label="Choose file"
                              title="Choose the file for this pane"
                              trigger={
                                <>
                                  <FileIcon path={splitPath} size={13} /> {baseName(splitPath)} <ChevronDown size={12} />
                                </>
                              }
                              items={tabs.map((t) => ({ label: t, checked: t === splitPath, onClick: () => setSplitPath(t) }))}
                            />
                            <button type="button" className={ide.toolBtn} onClick={() => setSplitPath(null)} aria-label="Close split" title="Close split">
                              <X size={14} />
                            </button>
                          </div>
                          <CodeEditor {...editorProps(splitPath, 'b')} active={focusPane === 'b'} />
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className={ide.empty}>
                      <div className={ide.emptyMark} aria-hidden="true">
                        <FileText size={30} strokeWidth={1.3} />
                      </div>
                      <h2>{ws.plan.name}</h2>
                      <p>Open a file from the Explorer, or press</p>
                      <ul>
                        <li>
                          <span>Quick open a file</span>
                          <kbd>{mod}</kbd>
                          <kbd>P</kbd>
                        </li>
                        <li>
                          <span>Show all commands</span>
                          <kbd>{mod}</kbd>
                          <kbd>⇧</kbd>
                          <kbd>P</kbd>
                        </li>
                        <li>
                          <span>Search in all files</span>
                          <kbd>{mod}</kbd>
                          <kbd>⇧</kbd>
                          <kbd>F</kbd>
                        </li>
                        <li>
                          <span>Ask the assistant</span>
                          <kbd>{mod}</kbd>
                          <kbd>⇧</kbd>
                          <kbd>A</kbd>
                        </li>
                      </ul>
                    </div>
                  )}
                </div>

                {previewOn && (
                  <>
                    <Resizer axis="x" invert value={prefs.previewW} min={300} max={760} onChange={(v) => updatePrefs({ previewW: v })} onReset={() => updatePrefs({ previewW: 440 })} label="Resize preview" />
                    <aside className={ide.previewDock} style={{ width: prefs.previewW }} aria-label="Live preview">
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
                    </aside>
                  </>
                )}
              </div>
            )}

            {view === 'database' && (
              <div className={ide.viewPad}>
                <DatabaseView plan={ws.plan} selected={table} onSelect={setTable} migrated={migrated} migrating={migrating} onMigrate={migrate} />
              </div>
            )}
            {view === 'diff' && diffTarget && (() => {
              const dp = diffTarget.path;
              const entry = diffTarget.kind === 'history' ? history[dp]?.[diffTarget.index] : null;
              const base = diffTarget.kind === 'history' ? entry?.text ?? '' : dp in committed ? committed[dp] : null;
              const baseLabel = diffTarget.kind === 'history' ? `Saved ${entry ? new Date(entry.t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : ''}` : dp in committed ? 'Last commit' : 'Nothing (new file)';
              return (
                <DiffView
                  path={dp}
                  base={base}
                  current={contents[dp] ?? ''}
                  baseLabel={baseLabel}
                  currentLabel="Working copy"
                  lang={langOf(dp)}
                  prefs={prefs}
                  onClose={() => setView('code')}
                  onOpenFile={() => (contents[dp] != null ? openFile(dp) : toast('This file was deleted', 'info'))}
                  onRevert={diffTarget.kind === 'history' ? () => restoreHistory(dp, diffTarget.index) : () => askRevert(dp)}
                />
              );
            })()}
            {view === 'deploy' && (
              <div className={ide.viewPad}>
                <DeployView deploy={deploy} run={deployRun} files={contents} ready={phase === 'ready'} onDeploy={runDeploy} onRollback={rollbackDeploy} onCancel={cancelDeploy} />
                {confirmDeploy && <Confirm {...confirmDeploy} onCancel={() => setConfirmDeploy(null)} />}
              </div>
            )}
          </div>

          {/* ─── Bottom panel ─── */}
          {!full && bottomOpen && (
            <>
              <Resizer axis="y" invert grip value={prefs.bottomH} min={110} max={560} onChange={(v) => (setBottomMax(false), updatePrefs({ bottomH: v }))} onCollapse={() => setBottomOpen(false)} onReset={() => updatePrefs({ bottomH: 236 })} label="Drag to resize the panel; drag all the way down to close it" />
              <div className={ide.bottom} style={{ height: bottomMax ? '62%' : prefs.bottomH }} data-open="true">
                <div className={ide.bottomTabs} role="tablist" aria-label="Panel">
                  {[
                    ['terminal', 'Terminal'],
                    ['log', 'Build log'],
                    ['problems', 'Problems'],
                  ].map(([id, label]) => (
                    <button key={id} type="button" role="tab" aria-selected={bottomTab === id} className={ide.bottomTab} onClick={() => showBottom(id)}>
                      {label}
                      {id === 'problems' && (totals.errors + totals.warnings > 0 ? <i data-sev={totals.errors ? 'error' : 'warning'}>{totals.errors + totals.warnings}</i> : null)}
                    </button>
                  ))}
                  <div className={ide.stages} aria-label="Build stages">
                    {STAGES.map((s, i) => (
                      <span key={s} className={`${ide.stageChip} ${i < stagesDone ? ide.stageDone : ''}`}>
                        <StatusDot done={i < stagesDone} />
                        {s}
                      </span>
                    ))}
                  </div>
                  <button type="button" className={ide.toolBtn} onClick={() => (setBottomMax((m) => !m), setBottomOpen(true))} aria-label={bottomMax ? 'Restore panel size' : 'Maximize panel'} title={bottomMax ? 'Restore panel size' : 'Maximize panel'}>
                    {bottomMax ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
                  </button>
                  <button type="button" className={ide.toolBtn} onClick={() => setBottomOpen(false)} aria-label="Close panel" title={`Close panel (${mod} J)`}>
                    <X size={15} />
                  </button>
                </div>
                {bottomOpen && (
                  <div className={ide.bottomBody} data-scroll>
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
                    {bottomTab === 'problems' && <ProblemsPanel groups={problemGroups} onOpen={(p, line, col) => openFile(p, { line, col })} onFix={applyQuickFix} onFixAll={fixAllInFile} />}
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* ─── Assistant ─── */}
        {!full && rightOpen && (
          <>
            <Resizer axis="x" invert value={prefs.rightW} min={280} max={560} onChange={(v) => updatePrefs({ rightW: v })} onReset={() => updatePrefs({ rightW: 344 })} label="Resize assistant" />
            <div className={ide.rightDock} style={{ width: prefs.rightW }}>
              <RightPanel ws={ws} messages={messages} onAsk={ask} busy={asking} onOpenPlan={() => setPlanOpen(true)} onOpenCanvas={() => router.push('/editor')} onHide={() => setRightOpen(false)} />
            </div>
          </>
        )}
        {/* open-tabs on the edge of a closed side panel */}
        {!full && !sidebarOpen && (
          <button type="button" className={`${ide.edgeTab} ${ide.edgeLeft}`} onClick={() => setSidebarOpen(true)} aria-label="Open the sidebar" title={`Open the sidebar (${mod} B)`}>
            <PanelLeftOpen size={14} />
            <span>{RAIL.find((r) => r.id === rail)?.label || 'Sidebar'}</span>
          </button>
        )}
        {!full && !rightOpen && (
          <button type="button" className={`${ide.edgeTab} ${ide.edgeRight}`} onClick={() => setRightOpen(true)} aria-label="Open the assistant panel" title={`Open the assistant panel (${mod} ⇧ A)`}>
            <PanelRightOpen size={14} />
            <span>Assistant</span>
          </button>
        )}
      </div>

      <StatusBar
        changes={changes.length}
        errors={totals.errors}
        warnings={totals.warnings}
        phase={phase}
        cursor={cursor}
        lang={lang}
        onLang={(id) => current && setLangOverride((o) => ({ ...o, [current]: id }))}
        tabSize={prefs.tabSize}
        onTabSize={() => updatePrefs({ tabSize: prefs.tabSize === 2 ? 4 : 2 })}
        services={{ running: services.filter((s) => s.running).length, total: services.length }}
        aiOpen={rightOpen}
        onToggleAi={() => setRightOpen((o) => !o)}
        onGit={() => showPanel('git')}
        onProblems={() => showBottom('problems')}
        panelOpen={bottomOpen && !full}
        onTogglePanel={() => setBottomOpen((o) => !o)}
        mod={mod}
        onGoto={() => exec('edit.goto')}
        onServices={() => showPanel('run')}
        hasFile={view === 'code' && !!current && !writing}
        saveState={saveState}
        unread={unread}
        notesOpen={notesOpen}
        onNotes={() => (setNotesOpen((o) => !o), setUnread(0))}
      />

      {overlays}
    </div>
  );
}
