'use client';

/**
 * DeployerIO — publish a project as a live website.
 * --------------------------------------------------
 * Designed like BuildIO (design-kit/08-THEME-DARK-DEVTOOL.md + 06-PRODUCT-UI.md):
 * the same header, glow, dot grid, glyph field and glass side panels.
 *
 *   left    your projects, with what's live in each environment
 *   middle  pick a source (Canvas design · Code workspace · a folder), see what
 *           will happen before deploying (framework, blockers, secret check),
 *           deploy to Preview / Staging / Production, then follow the real
 *           pipeline and streamed build log
 *   right   the selected project's environments (live URLs) and deployment
 *           history, with rollback, cancel and per-release links
 *
 * Backed by the Site Host engine (API-Server/app/sitehost, lib/sitehost.js).
 * Every status, stage, log line and URL comes from the server — nothing here is
 * simulated, and limitations the server reports are shown as they are.
 */

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle, ArrowUpRight, Check, Clock, FileArchive, FolderInput, Github, Import, Trash2, ExternalLink, FileCode, FolderOpen, History, Layers, Loader2, Lock, LogIn, Palette, Plus, RotateCcw, Rocket, Server, ShieldCheck, Upload, X,
} from 'lucide-react';
import { api, ApiError, readFolder, readGitHub, readZip, takeDraft, formatBytes, timeAgo } from '@/lib/sitehost';
import { loadImported, removeImported, saveImported } from '@/lib/importedFiles';
import { ensureProjectId, loadProject } from '@/lib/project';
import { generateExportFiles } from '../editor/_lib/exportFiles';
import { variablesCss } from '../editor/_lib/variables';
import { buildWorkspace } from '../code/_lib/workspace';
import ConsoleHeader from '../prompt-entry/_components/ConsoleHeader';
import ShellGlyphs from '../prompt-entry/_components/ShellGlyphs';
import { trackGlass } from '../prompt-entry/_components/motionBase';
import pe from '../prompt-entry/prompt-entry.module.css';
import s from './deployer.module.css';
import { Confirm, ENVS, Preflight, RunCard, StatusPill } from './_shared/DeployUi';
import { useDeployRun } from './_shared/useDeployRun';
import ProjectWorkspace from './_shared/ProjectWorkspace';
import PipGuide from './_shared/PipGuide';
import { SkeletonCard } from '@/components/kit/Skeleton';
import { friendlyError } from '@/lib/friendlyError';
import { undoToast } from '@/components/kit/store';

// The custom cursor (GSAP) is decoration: it loads after the page, not with it.
const TargetCursor = dynamic(() => import('../prompt-entry/_components/TargetCursor'), { ssr: false });

const SOURCES = [
  { id: 'canvas', label: 'Canvas design', Icon: Palette },
  { id: 'code', label: 'Code workspace', Icon: FileCode },
  { id: 'folder', label: 'Upload folder', Icon: FolderOpen },
];
const BUILDER_PREFS_KEY = 'aakaario:prompt-prefs';

function newProjectId() {
  const raw = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `p-${raw.replace(/[^A-Za-z0-9]/g, '').slice(0, 24)}`;
}

// Projects this browser knows about, so the sidebar lists them before their
// first deploy: ones added with "+", the project open in BuildIO / CanvasIO /
// Code, and the canvases the Team panel has seen. Deployed projects come from
// the server and are merged in on top (live dots, status).
const LOCAL_PROJECTS_KEY = 'aakaario:deployer:projects';
const TEAM_PROJECTS_KEY = 'aakaario:team:projects';

function readList(key) {
  try {
    const v = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(v) ? v.filter((p) => p && p.id) : [];
  } catch {
    return [];
  }
}

function writeLocalProjects(list) {
  try {
    localStorage.setItem(LOCAL_PROJECTS_KEY, JSON.stringify(list.slice(0, 50)));
  } catch {
    /* storage full or blocked — the list still works for this visit */
  }
}

// Add or refresh one project in the local list (newest first).
function rememberProject(list, entry) {
  const prev = list.find((p) => p.id === entry.id);
  const next = [{ ...prev, ...entry, name: entry.name || prev?.name || '', updatedAt: entry.updatedAt || prev?.updatedAt || Date.now() }, ...list.filter((p) => p.id !== entry.id)];
  writeLocalProjects(next);
  return next;
}

function readBuilderPrefs() {
  try {
    return { cursor: true, glyphs: true, ...JSON.parse(localStorage.getItem(BUILDER_PREFS_KEY) || '{}') };
  } catch {
    return { cursor: true, glyphs: true };
  }
}

// ── the page ─────────────────────────────────────────────────────────────────
export default function DeployerPage() {
  const shellRef = useRef(null);
  const fileInput = useRef(null);
  const folderInput = useRef(null);
  const importFolderInput = useRef(null);
  const importZipInput = useRef(null);

  const [prefs, setPrefs] = useState({ cursor: false, glyphs: true });
  const [caps, setCaps] = useState(null);
  const [fatal, setFatal] = useState(null); // { code, message } — signed out / engine missing / offline
  const [connecting, setConnecting] = useState(true); // first contact with the engine not answered yet
  const [rechecking, setRechecking] = useState(false);
  const [projects, setProjects] = useState([]);
  const [localProjects, setLocalProjects] = useState([]); // { id, name, from, updatedAt }
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState('');
  const [importOpen, setImportOpen] = useState(false);
  const [ghUrl, setGhUrl] = useState('');
  const [importing, setImporting] = useState(null); // { label, done?, total? }
  const [importError, setImportError] = useState('');
  const [project, setProject] = useState({ id: '', name: '' });
  const [targets, setTargets] = useState([]);
  const [history, setHistory] = useState([]);

  const [sourceKind, setSourceKind] = useState('canvas');
  const [sources, setSources] = useState({ canvas: null, code: null, folder: null }); // { files, label, detail }
  const [analysis, setAnalysis] = useState(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [env, setEnv] = useState('preview');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null); // { kind: 'error'|'info', text }

  const [confirm, setConfirm] = useState(null);
  const [dragging, setDragging] = useState(false);

  const source = sources[sourceKind];

  // ── load ──
  const handleError = useCallback((err) => {
    if (!(err instanceof ApiError)) return setNotice({ kind: 'error', text: err?.message || 'Something went wrong.' });
    if (['SIGNED_OUT', 'NOT_INSTALLED', 'OFFLINE'].includes(err.code)) setFatal({ code: err.code, message: friendlyError(err) });
    else setNotice({ kind: 'error', text: friendlyError(err) });
  }, []);

  const refreshProjects = useCallback(async () => {
    try {
      const { projects: list } = await api.projects();
      setProjects(list);
      setFatal(null);
      return list;
    } catch (err) {
      handleError(err);
      return null;
    }
  }, [handleError]);

  const refreshProject = useCallback(
    async (id) => {
      if (!id) {
        setTargets([]);
        setHistory([]);
        return;
      }
      try {
        const [t, h] = await Promise.all([api.targets(id), api.history(id)]);
        setTargets(t.targets);
        setHistory(h.deployments);
      } catch (err) {
        handleError(err);
      }
    },
    [handleError],
  );

  const run = useDeployRun({ onSettled: (dep) => (refreshProjects(), refreshProject(dep.project_id)), onError: (err) => handleError(err) });
  const current = run.current;
  const running = run.running;
  const canDeploy = !!source?.files && !!analysis?.ok && !analyzing && !busy && !run.busy && !running && !fatal;

  // First load: builder prefs, hand-off draft, the current project's sources, capabilities, projects.
  useEffect(() => {
    let cancelled = false;
    const t = setTimeout(async () => {
      setPrefs(readBuilderPrefs());
      const stored = loadProject();
      const draft = takeDraft();
      const next = { canvas: null, code: null, folder: null };

      // Canvas design: the canvas the project saved (or the one handed over).
      const els = stored?.canvas?.elements;
      if (els?.length) {
        const html = generateExportFiles(els, variablesCss(stored.canvas.variables || {}))['index.html'];
        next.canvas = { files: { 'index.html': html }, label: stored?.title || stored?.plan?.name || 'Canvas design', detail: `${els.length} elements → index.html` };
      }
      // Code workspace: the files Code generated for this project.
      if (stored?.plan) {
        try {
          const ws = buildWorkspace(stored);
          const files = Object.fromEntries(ws.files.map((f) => [f.path, f.content]));
          next.code = { files, label: ws.plan.name, detail: `${ws.files.length} files · ${ws.typeLabel}` };
        } catch {
          /* no workspace for this project */
        }
      }
      if (draft?.files) {
        const label = draft.name || 'Handed over';
        next[draft.source === 'code' ? 'code' : 'canvas'] = {
          files: draft.files, label, detail: `${Object.keys(draft.files).length} file${Object.keys(draft.files).length === 1 ? '' : 's'} from ${draft.source === 'code' ? 'Code' : 'CanvasIO'}`,
        };
      }
      if (cancelled) return;
      setSources(next);
      setSourceKind(draft?.source === 'code' ? 'code' : draft?.files ? 'canvas' : next.canvas ? 'canvas' : next.code ? 'code' : 'folder');
      if (draft?.env && ENVS.some((e) => e.id === draft.env)) setEnv(draft.env);
      const hasOpenProject = !!(stored && (stored.plan || stored.canvas?.elements?.length || stored.prompt));
      const id = draft?.projectId || (hasOpenProject ? ensureProjectId() : '');
      const name = draft?.name || stored?.title || stored?.plan?.name || '';
      setProject({ id: id || newProjectId(), name });

      let local = readList(LOCAL_PROJECTS_KEY);
      for (const t of readList(TEAM_PROJECTS_KEY)) {
        if (!local.some((p) => p.id === t.id)) local.push({ id: t.id, name: t.title || 'Untitled design', from: 'canvas', updatedAt: t.updatedAt || 0 });
      }
      if (id) local = rememberProject(local, { id, name: name || 'Current project', from: stored?.plan ? 'code' : 'canvas', updatedAt: stored?.updatedAt || Date.now() });
      setLocalProjects(local);

      try {
        setCaps(await api.capabilities());
      } catch (err) {
        handleError(err);
      }
      if (cancelled) return;
      setConnecting(false);
      const list = await refreshProjects();
      if (!id && !draft) {
        if (list?.length) setProject({ id: list[0].project_id, name: list[0].name });
        else if (local.length) setProject({ id: local[0].id, name: local[0].name });
      }
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [handleError, refreshProjects]);

  // Ask the engine again (Try again button, and every 5 s while it's down or
  // unreachable) — so the page comes alive by itself once the server restarts.
  const recheck = useCallback(async () => {
    setRechecking(true);
    try {
      setCaps(await api.capabilities());
      setFatal(null);
      setNotice(null);
      await refreshProjects();
    } catch (err) {
      handleError(err);
    } finally {
      setRechecking(false);
    }
  }, [handleError, refreshProjects]);

  const engineDown = fatal && fatal.code !== 'SIGNED_OUT';
  useEffect(() => {
    if (!engineDown) return undefined;
    const timer = setInterval(recheck, 5000);
    return () => clearInterval(timer);
  }, [engineDown, recheck]);

  useEffect(() => {
    if (fatal || !project.id) return undefined;
    const t = setTimeout(() => refreshProject(project.id), 0);
    return () => clearTimeout(t);
  }, [fatal, project.id, refreshProject]);

  // ── analyse the chosen source (debounced) ──
  useEffect(() => {
    if (!source?.files || fatal) {
      const t = setTimeout(() => setAnalysis(null), 0);
      return () => clearTimeout(t);
    }
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      setAnalyzing(true);
      try {
        setAnalysis(await api.analyze(source.files, ctrl.signal));
      } catch (err) {
        if (err?.name !== 'AbortError') handleError(err);
      } finally {
        setAnalyzing(false);
      }
    }, 250);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [source, fatal, handleError]);

  // ── actions ──
  const deployNow = async () => {
    setConfirm(null);
    if (!source?.files) return;
    setBusy(true);
    setNotice(null);
    try {
      const body = {
        project_id: project.id,
        project_name: (project.name || source.label || 'My site').slice(0, 80),
        env,
        files: source.files,
        commit: (sourceKind === 'folder' ? source.label : SOURCES.find((x) => x.id === sourceKind).label).slice(0, 64),
      };
      const dep = await run.deploy(body);
      if (dep && !dep.created) setNotice({ kind: 'info', text: 'This exact version is already deploying — following it.' });
      refreshProjects();
    } catch (err) {
      handleError(err);
    } finally {
      setBusy(false);
    }
  };

  const requestDeploy = () => {
    if (!canDeploy) return;
    if (env === 'production') {
      setConfirm({
        title: 'Deploy to production?',
        body: `“${project.name || source.label}” will be published to your public address. The current live version stays available to roll back to.`,
        action: 'Deploy to production',
        onConfirm: deployNow,
      });
    } else deployNow();
  };

  const doCancel = async (dep) => {
    setConfirm(null);
    if (await run.cancel(dep)) refreshProject(dep.project_id);
  };

  const doRollback = async (dep) => {
    setConfirm(null);
    await run.rollback(dep);
  };

  const pickFolder = async (fileList) => {
    if (!fileList?.length) return;
    try {
      const max = caps?.limits ? { maxFiles: caps.limits.max_files, maxBytes: caps.limits.max_total_mb * 1024 * 1024 } : undefined;
      const { files, root, skipped, total } = await readFolder(fileList, max);
      const count = Object.keys(files).length;
      if (!count) throw new Error('No files to deploy in that selection.');
      const notes = [];
      if (skipped.dirs.length) notes.push(`skipped ${skipped.dirs.join(', ')}`);
      if (skipped.envFiles.length) notes.push(`left out ${skipped.envFiles.length} .env file${skipped.envFiles.length === 1 ? '' : 's'} (secrets)`);
      setSources((x) => ({ ...x, folder: { files, label: root || (count === 1 ? Object.keys(files)[0] : 'Selected files'), detail: `${count} files · ${formatBytes(total)}${notes.length ? ` · ${notes.join(' · ')}` : ''}` } }));
      setSourceKind('folder');
      if (!project.name && root) setProject((p) => ({ ...p, name: root }));
    } catch (err) {
      setNotice({ kind: 'error', text: friendlyError(err) });
    }
  };

  const onKeyDown = (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      requestDeploy();
    }
  };

  // Every project: deployed ones (server) first by activity, then the rest.
  const allProjects = useMemo(() => {
    const seen = new Set();
    const out = projects.map((p) => {
      seen.add(p.project_id);
      return { id: p.project_id, name: p.name, live: p.live || {}, latest: p.latest, updatedAt: p.updated_at, deployed: true };
    });
    for (const p of localProjects) {
      if (seen.has(p.id)) continue;
      seen.add(p.id);
      out.push({ id: p.id, name: p.name || 'Untitled project', live: {}, latest: null, updatedAt: p.updatedAt, deployed: false, from: p.from });
    }
    // The project being set up (e.g. a renamed new one) shows even before it is saved.
    if (project.id && !seen.has(project.id) && project.name) out.unshift({ id: project.id, name: project.name, live: {}, latest: null, updatedAt: 0, deployed: false });
    return out;
  }, [projects, localProjects, project.id, project.name]);

  const selectProject = async (p) => {
    setProject({ id: p.id, name: p.name });
    run.clear();
    setNotice(null);
    const local = localProjects.find((x) => x.id === p.id);
    if (local?.from === 'import') {
      const saved = await loadImported(p.id);
      if (saved?.files) {
        setSources((x) => ({ ...x, folder: { files: saved.files, label: p.name, detail: saved.detail } }));
        setSourceKind('folder');
      } else setNotice({ kind: 'info', text: `The imported files of “${p.name}” aren’t stored in this browser any more — import them again, or choose a source below.` });
    }
  };

  // Import a project from outside Aakaar: a folder, a .zip or a public GitHub repo.
  const limits = caps?.limits ? { maxFiles: caps.limits.max_files, maxBytes: caps.limits.max_total_mb * 1024 * 1024 } : undefined;
  const importProject = async (kind, arg) => {
    setImportError('');
    setImporting({ label: kind === 'github' ? 'Reading the repository…' : kind === 'zip' ? 'Unpacking the archive…' : 'Reading the folder…' });
    try {
      const out =
        kind === 'github'
          ? await readGitHub(arg, limits, { onProgress: (done, total) => setImporting({ label: 'Downloading files…', done, total }) })
          : kind === 'zip'
            ? await readZip(arg, limits)
            : await readFolder(arg, limits);
      const count = Object.keys(out.files).length;
      if (!count) throw new Error('Nothing to deploy in there.');
      const notes = [];
      if (out.skipped.dirs.length) notes.push(`skipped ${out.skipped.dirs.join(', ')}`);
      if (out.skipped.envFiles.length) notes.push(`left out ${out.skipped.envFiles.length} .env file${out.skipped.envFiles.length === 1 ? '' : 's'}`);
      const origin = kind === 'github' ? `GitHub ${out.repo}` : kind === 'zip' ? 'a .zip' : 'a folder';
      const detail = `${count} files · ${formatBytes(out.total)} · imported from ${origin}${notes.length ? ` · ${notes.join(' · ')}` : ''}`;
      const name = (out.root || 'Imported project').slice(0, 80);
      const entry = { id: newProjectId(), name, from: 'import', origin: kind, updatedAt: Date.now() };
      const stored = await saveImported(entry.id, { files: out.files, detail, origin: kind });
      setLocalProjects((list) => rememberProject(list, entry));
      setProject({ id: entry.id, name });
      run.clear();
      setSources((x) => ({ ...x, folder: { files: out.files, label: name, detail } }));
      setSourceKind('folder');
      setNotice(stored ? { kind: 'info', text: `Imported “${name}” — ${count} files. Pick an environment and deploy.` } : { kind: 'info', text: `Imported “${name}” for this visit (this browser wouldn’t store the files, so import again after a reload).` });
      setImportOpen(false);
      setGhUrl('');
    } catch (err) {
      setImportError(err?.message || 'Import failed.');
    } finally {
      setImporting(null);
    }
  };

  const addProject = (e) => {
    e.preventDefault();
    const name = newName.trim();
    if (!name) return;
    const entry = { id: newProjectId(), name: name.slice(0, 80), from: 'new', updatedAt: Date.now() };
    setLocalProjects((list) => rememberProject(list, entry));
    selectProject(entry);
    setNewName('');
    setAdding(false);
  };

  // Gone from the list at once, with Undo; its imported files are dropped
  // only once the Undo window closes.
  const removeProject = (p) => {
    let before = null;
    setLocalProjects((list) => {
      before = list;
      const next = list.filter((x) => x.id !== p.id);
      writeLocalProjects(next);
      return next;
    });
    const wasCurrent = project;
    if (project.id === p.id) {
      const rest = allProjects.filter((x) => x.id !== p.id);
      if (rest.length) selectProject(rest[0]);
      else setProject({ id: newProjectId(), name: '' });
    }
    undoToast({
      message: `Removed ${p.name || 'project'} from this list`,
      commit: () => removeImported(p.id),
      onUndo: () => {
        if (before) {
          writeLocalProjects(before);
          setLocalProjects(before);
        }
        if (wasCurrent.id === p.id) setProject(wasCurrent);
      },
    });
  };

  // Keep a renamed project's name in the local list.
  const renameCurrent = (name) => {
    setProject((p) => ({ ...p, name }));
    setLocalProjects((list) => (list.some((x) => x.id === project.id) ? rememberProject(list, { id: project.id, name }) : list));
  };

  const selectedProject = projects.find((p) => p.project_id === project.id);
  const envTarget = (id) => targets.find((t) => t.env === id);

  const deployHint = useMemo(() => {
    if (fatal) return null;
    if (!source?.files) return 'Choose what to deploy first.';
    if (analyzing) return 'Checking your files…';
    if (analysis && !analysis.ok) return 'Fix the issue above to deploy.';
    if (running) return 'A deployment is in progress.';
    return null;
  }, [fatal, source, analyzing, analysis, running]);

  return (
    <div className={`${pe.root} ${s.page}`} onKeyDown={onKeyDown}>
      <a href="#deployer-main" className={pe.skip}>
        Skip to deploy
      </a>
      {prefs.cursor && <TargetCursor />}
      <ConsoleHeader />

      <div ref={shellRef} className={s.shell}>
        <div className={pe.glow} aria-hidden="true" />
        <div className={pe.grid} aria-hidden="true" />
        {prefs.glyphs && <ShellGlyphs rootRef={shellRef} />}

        {/* ── left: projects ── */}
        <aside className={`${s.side} ${pe.glass} ${pe.glassDeep}`} onPointerMove={trackGlass} aria-label="Your projects">
          <div className={s.sideInner}>
            <div className={s.sideHead}>
              <span className={s.sideLabel}>Projects</span>
              <span className={s.sideActions}>
                <button
                  type="button"
                  className={s.iconBtn}
                  title="Import a project"
                  aria-label="Import a project"
                  aria-expanded={importOpen}
                  onClick={() => (setImportOpen((v) => !v), setAdding(false), setImportError(''))}
                >
                  {importOpen ? <X size={15} /> : <Import size={15} />}
                </button>
                <button type="button" className={s.iconBtn} title="New project" aria-label="New project" aria-expanded={adding} onClick={() => (setAdding((v) => !v), setImportOpen(false))}>
                  {adding ? <X size={15} /> : <Plus size={15} />}
                </button>
              </span>
            </div>
            {importOpen && (
              <div className={s.importPanel}>
                <p className={s.importTitle}>Import a project from outside</p>
                <div className={s.importChoices}>
                  <button type="button" className={s.importChoice} disabled={!!importing} onClick={() => importFolderInput.current?.click()}>
                    <FolderInput size={15} aria-hidden="true" />
                    <span>
                      <b>Folder</b>
                      <small>A site or built app on your computer</small>
                    </span>
                  </button>
                  <button type="button" className={s.importChoice} disabled={!!importing} onClick={() => importZipInput.current?.click()}>
                    <FileArchive size={15} aria-hidden="true" />
                    <span>
                      <b>.zip file</b>
                      <small>A zipped project or download</small>
                    </span>
                  </button>
                </div>
                <form
                  className={s.importGithub}
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (ghUrl.trim() && !importing) importProject('github', ghUrl);
                  }}
                >
                  <Github size={15} aria-hidden="true" />
                  <input value={ghUrl} onChange={(e) => setGhUrl(e.target.value)} placeholder="github.com/owner/repo" aria-label="Public GitHub repository" disabled={!!importing} spellCheck={false} />
                  <button type="submit" className={s.btnPrimary} disabled={!ghUrl.trim() || !!importing}>
                    Import
                  </button>
                </form>
                {importing && (
                  <p className={s.importStatus} role="status">
                    <Loader2 size={13} className={s.spin} aria-hidden="true" />
                    {importing.label}
                    {importing.total ? ` ${importing.done}/${importing.total}` : ''}
                  </p>
                )}
                {importError && (
                  <p className={s.importError} role="alert">
                    <AlertTriangle size={13} aria-hidden="true" /> {importError}
                  </p>
                )}
                <small className={s.importNote}>Dependencies (node_modules) and .env files are left out. Public GitHub repos only.</small>
                <input ref={importFolderInput} type="file" hidden webkitdirectory="" directory="" multiple onChange={(e) => (importProject('folder', e.target.files), (e.target.value = ''))} />
                <input ref={importZipInput} type="file" hidden accept=".zip,application/zip" onChange={(e) => (e.target.files?.[0] && importProject('zip', e.target.files[0]), (e.target.value = ''))} />
              </div>
            )}
            {adding && (
              <form className={s.addProject} onSubmit={addProject}>
                <input
                  autoFocus
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  onKeyDown={(e) => e.key === 'Escape' && (setAdding(false), setNewName(''))}
                  placeholder="Project name"
                  maxLength={80}
                  aria-label="New project name"
                />
                <button type="submit" className={s.btnPrimary} disabled={!newName.trim()}>
                  Add
                </button>
              </form>
            )}
            {allProjects.length === 0 ? (
              <p className={s.sideEmpty}>No projects yet. Press + to add one, import one from your computer or GitHub, or build something in BuildIO — it shows up here.</p>
            ) : (
              <ul className={s.projectList}>
                {allProjects.map((p) => (
                  <li key={p.id} className={s.projectRow}>
                    <button type="button" className={s.projectItem} aria-current={p.id === project.id ? 'true' : undefined} onClick={() => selectProject(p)}>
                      <span className={s.projectName}>{p.id === project.id && project.name ? project.name : p.name}</span>
                      <span className={s.projectMeta}>
                        {ENVS.map((e) => (
                          <i key={e.id} className={s.envDot} data-on={p.live[e.id] ? 'true' : undefined} title={`${e.label}: ${p.live[e.id] ? 'live' : 'not deployed'}`} />
                        ))}
                        {p.latest ? <StatusPill status={p.latest.status} /> : <span className={s.projectTag}>{p.from === 'canvas' ? 'Design' : p.from === 'code' ? 'Code' : p.from === 'import' ? 'Imported' : 'Not deployed'}</span>}
                        {p.updatedAt ? <small>{timeAgo(p.updatedAt)}</small> : null}
                      </span>
                    </button>
                    {!p.deployed && localProjects.some((x) => x.id === p.id) && (
                      <button type="button" className={s.projectRemove} title={`Remove ${p.name}`} aria-label={`Remove ${p.name}`} onClick={() => removeProject(p)}>
                        <Trash2 size={13} />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
            <p className={s.sideNote}>
              <ShieldCheck size={13} aria-hidden="true" /> Every release is checked before it goes live
            </p>
          </div>
        </aside>

        {/* ── middle: deploy ── */}
        <main id="deployer-main" className={s.main}>
          <div className={s.mainInner}>
            <header className={s.pageHead}>
              <div className={`${pe.eyebrow} ${pe.label}`}>
                <span className={pe.liveDot} aria-hidden="true" />
                Ship it
              </div>
              <div className={`${pe.heroMark} ${s.heroMark}`}>
                <h1 className={pe.wordmark} aria-label="DeployerIO">
                  <span className={pe.wordLine} aria-hidden="true">
                    <span className={pe.letter}>
                      <span className={pe.letterLead}>D</span>
                    </span>
                    {'eployer'.split('').map((c, i) => (
                      <span key={i} className={pe.letter}>
                        {c}
                      </span>
                    ))}
                    <span className={`${pe.letter} ${pe.letterAccent}`}>I</span>
                    <span className={`${pe.letter} ${pe.letterAccent}`}>O</span>
                  </span>
                </h1>
              </div>
              <p className={pe.lede}>Put your project online — preview it, test it on staging, then publish to production. Every release is verified before it goes live, and the last one is always one click away.</p>
            </header>

            {connecting ? (
              <section className={s.card} aria-live="polite" aria-label="Connecting to the deployment engine">
                <SkeletonCard lines={3} style={{ border: 0, padding: 0, background: 'transparent' }} />
                <p style={{ marginTop: 10, fontSize: 13, opacity: 0.65 }}>Checking what this server can deploy…</p>
              </section>
            ) : fatal ? (
              <section className={`${s.card} ${s.fatal} ${s.withPip}`} aria-live="polite">
                <PipGuide fatal={fatal} />
                {fatal.code === 'SIGNED_OUT' ? <Lock size={20} aria-hidden="true" /> : <Server size={20} aria-hidden="true" />}
                <div>
                  <h2>{fatal.code === 'SIGNED_OUT' ? 'Sign in to deploy' : fatal.code === 'OFFLINE' ? 'Can’t reach the deployment server' : 'Deployment engine not running'}</h2>
                  <p>{fatal.message}</p>
                  {fatal.code === 'SIGNED_OUT' ? (
                    <Link href="/login?next=/deployer" className={s.btnPrimary}>
                      <LogIn size={14} /> Sign in
                    </Link>
                  ) : (
                    <>
                      {fatal.code === 'NOT_INSTALLED' && (
                        <div className={s.fatalHelp}>
                          <span>The API server on this machine is running code from before the engine was added. Restart it in a VS Code terminal:</span>
                          <code>Ctrl+C, then: .\venv\Scripts\python.exe main.py</code>
                        </div>
                      )}
                      {fatal.code === 'OFFLINE' && (
                        <div className={s.fatalHelp}>
                          <span>Start the API server in a VS Code terminal:</span>
                          <code>cd Aakaar.Io-main\API-Server, then: .\venv\Scripts\python.exe main.py</code>
                        </div>
                      )}
                      <div className={s.fatalActions}>
                        <button type="button" className={s.btnGhost} onClick={recheck} disabled={rechecking}>
                          {rechecking ? <Loader2 size={14} className={s.spin} /> : <RotateCcw size={14} />} {rechecking ? 'Checking…' : 'Try again'}
                        </button>
                        <small>Checking again automatically every 5 seconds.</small>
                      </div>
                    </>
                  )}
                </div>
              </section>
            ) : (
              <>
                {/* Source: tabs joined to the card, like BuildIO's console */}
                <div className={pe.console}>
                  <div className={pe.consoleTabs} role="radiogroup" aria-label="What to deploy">
                    {SOURCES.map(({ id, label, Icon }) => (
                      <button key={id} type="button" role="radio" aria-checked={sourceKind === id} className={pe.consoleTab} onClick={() => setSourceKind(id)}>
                        <Icon size={16} aria-hidden="true" />
                        {label}
                      </button>
                    ))}
                  </div>
                  <section className={`${pe.composer} ${s.composer}`} data-drag={dragging ? 'true' : undefined}>
                    {/* Pip, the penguin guide, sitting on the box's top-right corner (like Bolt on the builder). */}
                    <PipGuide
                      sourceKind={sourceKind}
                      hasFiles={!!source?.files}
                      analysis={analysis}
                      analyzing={analyzing}
                      env={env}
                      current={current}
                      running={running}
                      hidden={dragging}
                    />
                    <div className={s.sourceBody}>
                      {sourceKind === 'folder' ? (
                        <div
                          className={s.dropZone}
                          onDragOver={(e) => {
                            e.preventDefault();
                            setDragging(true);
                          }}
                          onDragLeave={() => setDragging(false)}
                          onDrop={(e) => {
                            e.preventDefault();
                            setDragging(false);
                            pickFolder(e.dataTransfer.files);
                          }}
                        >
                          <Upload size={22} aria-hidden="true" />
                          <div>
                            <b>{source ? source.label : 'Drop files here, or choose a folder'}</b>
                            <small>{source ? source.detail : 'A built site (index.html, CSS, JS, images) or a Vite / React project. Dependencies and .env files are left out.'}</small>
                          </div>
                          <div className={s.dropActions}>
                            <button type="button" className={s.btnGhost} onClick={() => folderInput.current?.click()}>
                              <FolderOpen size={14} /> Choose folder
                            </button>
                            <button type="button" className={s.btnGhost} onClick={() => fileInput.current?.click()}>
                              <Layers size={14} /> Choose files
                            </button>
                          </div>
                          <input ref={folderInput} type="file" hidden webkitdirectory="" directory="" multiple onChange={(e) => (pickFolder(e.target.files), (e.target.value = ''))} />
                          <input ref={fileInput} type="file" hidden multiple onChange={(e) => (pickFolder(e.target.files), (e.target.value = ''))} />
                        </div>
                      ) : source ? (
                        <div className={s.sourceSummary}>
                          <span className={s.sourceIcon} aria-hidden="true">
                            {sourceKind === 'canvas' ? <Palette size={18} /> : <FileCode size={18} />}
                          </span>
                          <div>
                            <b>{source.label}</b>
                            <small>{source.detail}</small>
                          </div>
                        </div>
                      ) : (
                        <div className={s.sourceEmpty}>
                          {sourceKind === 'canvas' ? (
                            <>
                              <b>No canvas design in this project yet</b>
                              <small>
                                Design a page in <Link href="/editor">CanvasIO</Link>, then use File → Deploy with DeployerIO — or upload a folder instead.
                              </small>
                            </>
                          ) : (
                            <>
                              <b>No code workspace in this project yet</b>
                              <small>
                                Start a project in <Link href="/prompt-entry">BuildIO</Link> to generate one — or upload a folder instead.
                              </small>
                            </>
                          )}
                        </div>
                      )}

                      {/* What will happen — the engine's own analysis */}
                      {source && (
                        <div className={s.analysis} aria-live="polite">
                          <Preflight analysis={analysis} analyzing={analyzing} />
                        </div>
                      )}
                    </div>

                    {/* Where + go */}
                    <div className={s.deployBar}>
                      <label className={s.nameField}>
                        <span>Project</span>
                        <input value={project.name} placeholder={source?.label || 'My site'} maxLength={80} onChange={(e) => renameCurrent(e.target.value)} />
                      </label>
                      <div className={s.envSwitch} role="radiogroup" aria-label="Environment">
                        {ENVS.map((e) => (
                          <button key={e.id} type="button" role="radio" aria-checked={env === e.id} title={e.hint} onClick={() => setEnv(e.id)} className={s.envOption}>
                            {e.label}
                          </button>
                        ))}
                      </div>
                      <button type="button" className={env === 'production' ? s.deployProd : s.deployBtn} disabled={!canDeploy} onClick={requestDeploy} title="Deploy (Ctrl + Enter)">
                        {busy ? <Loader2 size={15} className={s.spin} /> : <Rocket size={15} />}
                        Deploy to {ENVS.find((e) => e.id === env).label.toLowerCase()}
                      </button>
                    </div>
                    {deployHint && <p className={s.deployHint}>{deployHint}</p>}
                  </section>
                </div>

                {notice && (
                  <div className={s.notice} data-kind={notice.kind} role={notice.kind === 'error' ? 'alert' : 'status'}>
                    {notice.kind === 'error' ? <AlertTriangle size={15} /> : <Check size={15} />}
                    <span>{notice.text}</span>
                    <button type="button" aria-label="Dismiss" onClick={() => setNotice(null)}>
                      <X size={14} />
                    </button>
                  </div>
                )}

                {/* The deployment being followed */}
                <RunCard
                  run={run}
                  onCancel={(dep) => setConfirm({ title: 'Cancel this deployment?', body: 'It stops before going live. Your current live site stays as it is.', action: 'Cancel deployment', danger: true, onConfirm: () => doCancel(dep) })}
                />
                {/* The project's workspace: domains, Git, environment, build settings, monitoring, activity */}
                {project.id && (
                  <ProjectWorkspace
                    key={project.id}
                    projectId={project.id}
                    projectName={project.name}
                    caps={caps}
                    productionLive={!!envTarget('production')?.url}
                    onDeployed={(dep) => {
                      run.follow(dep);
                      refreshProjects();
                      refreshProject(project.id);
                    }}
                  />
                )}
              </>
            )}
          </div>
        </main>

        {/* ── right: environments + history ── */}
        <aside className={`${s.summary} ${pe.glass} ${pe.glassDeep}`} onPointerMove={trackGlass} aria-label="Environments and history">
          <div className={s.sideInner}>
            <span className={s.sideLabel}>{selectedProject ? selectedProject.name : project.name || 'New project'}</span>
            <ul className={s.envList}>
              {ENVS.map((e) => {
                const t = envTarget(e.id);
                return (
                  <li key={e.id} className={s.envRow} data-live={t?.url ? 'true' : undefined}>
                    <span className={s.envDotLg} aria-hidden="true" />
                    <div>
                      <b>{e.label}</b>
                      {t?.url ? (
                        <a href={t.url} target="_blank" rel="noopener noreferrer">
                          {t.url.replace(/^https?:\/\//, '')} <ArrowUpRight size={12} />
                        </a>
                      ) : (
                        <small>Not deployed</small>
                      )}
                      {t?.live_at && <small>Live {timeAgo(t.live_at)}</small>}
                    </div>
                  </li>
                );
              })}
            </ul>

            <span className={s.sideLabel}>
              <History size={12} aria-hidden="true" /> History
            </span>
            {history.length === 0 ? (
              <p className={s.sideEmpty}>No deployments yet.</p>
            ) : (
              <ul className={s.historyList}>
                {history.map((d) => (
                  <li key={d.id} className={s.historyItem} data-active={current?.id === d.id ? 'true' : undefined}>
                    <button type="button" className={s.historyMain} onClick={() => run.follow(d)}>
                      <span className={s.historyTop}>
                        <b>{ENVS.find((e) => e.id === d.env)?.label || d.env}</b>
                        <StatusPill status={d.status} />
                      </span>
                      <small>
                        <Clock size={11} aria-hidden="true" /> {timeAgo(d.created_at)}
                        {d.commit ? ` · ${d.commit}` : ''}
                        {d.framework ? ` · ${d.framework}` : ''}
                      </small>
                    </button>
                    <div className={s.historyActions}>
                      {d.deployment_url && (
                        <a href={d.deployment_url} target="_blank" rel="noopener noreferrer" title="Open this exact release" aria-label="Open this exact release" className={s.iconBtn}>
                          <ExternalLink size={13} />
                        </a>
                      )}
                      {d.rollback_available && (
                        <button
                          type="button"
                          className={s.iconBtn}
                          title="Roll back to this release"
                          aria-label="Roll back to this release"
                          onClick={() => setConfirm({ title: `Roll back ${d.env}?`, body: 'This release is checked again, then becomes live. The current one stays available to switch back to.', action: 'Roll back', onConfirm: () => doRollback(d) })}
                        >
                          <RotateCcw size={13} />
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}

            {caps && (
              <details className={s.caps}>
                <summary>What this server can deploy</summary>
                <ul>
                  <li data-on="true">Static sites (HTML, CSS, JS, images)</li>
                  <li data-on={caps.builds_enabled ? 'true' : undefined}>Vite, React and Next.js static builds{caps.builds_enabled ? '' : ' — builds are off on this server'}</li>
                  {caps.not_yet.map((n) => (
                    <li key={n}>{n} — not yet</li>
                  ))}
                </ul>
                <small>
                  Up to {caps.limits.max_files} files · {caps.limits.max_total_mb} MB · last {caps.limits.kept_releases} releases kept for rollback
                </small>
              </details>
            )}
          </div>
        </aside>
      </div>

      {confirm && <Confirm {...confirm} onCancel={() => setConfirm(null)} />}
    </div>
  );
}
