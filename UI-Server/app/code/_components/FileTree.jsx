'use client';

/**
 * FileTree — the Explorer
 * ----------------------------------------
 *  - folders first, VS Code style; file-type icons; the file open in the
 *    editor is outlined in the accent colour
 *  - filter box (fuzzy) that opens every folder with a match
 *  - git markers (M modified · U new), error / warning counts per file
 *  - new file / new folder / rename inline (F2), delete, duplicate, copy
 *    path, download — from the toolbar, the right-click menu or the keyboard
 *  - drag a file onto a folder to move it
 *  - ↑ ↓ ← → Home End Enter F2 Delete, with aria-activedescendant
 *  - an Outline of the open file (functions, types, models, headings)
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, ChevronsDownUp, Copy, Download, FilePlus, FolderPlus, GitCompare, History, Layers, ListTree, Pencil, RefreshCw, RotateCcw, Search, SquareSplitHorizontal, Trash2, X } from 'lucide-react';
import { baseName, dirName, fuzzy } from '../_lib/editor';
import { FileIcon, FolderIcon } from './icons';
import { ContextMenu } from './menus';
import styles from '../ide.module.css';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';

const cmp = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

function buildTree(paths, folders) {
  const root = { type: 'dir', name: '', path: '', children: [] };
  const dirs = new Map([['', root]]);
  const ensure = (p) => {
    if (dirs.has(p)) return dirs.get(p);
    const parent = ensure(dirName(p));
    const node = { type: 'dir', name: baseName(p), path: p, children: [] };
    parent.children.push(node);
    dirs.set(p, node);
    return node;
  };
  for (const f of folders) ensure(f);
  for (const p of paths) ensure(dirName(p)).children.push({ type: 'file', name: baseName(p), path: p });
  const sort = (n) => {
    n.children.sort((a, b) => (a.type === b.type ? cmp(a.name, b.name) : a.type === 'dir' ? -1 : 1));
    n.children.forEach((c) => c.type === 'dir' && sort(c));
  };
  sort(root);
  return root;
}

function NameInput({ initial = '', selectBase = false, onSubmit, onCancel, error, label }) {
  const ref = useRef(null);
  const done = useRef(false);
  useEffect(() => {
    const el = ref.current;
    el.focus();
    const dot = selectBase ? initial.lastIndexOf('.') : -1;
    el.setSelectionRange(0, dot > 0 ? dot : initial.length);
  }, [initial, selectBase]);
  const finish = (ok) => {
    if (done.current) return;
    const v = ref.current.value.trim();
    if (!ok || !v) {
      done.current = true;
      return onCancel();
    }
    if (onSubmit(v) !== false) done.current = true;
  };
  return (
    <span className={styles.nameWrap}>
      <input
        ref={ref}
        defaultValue={initial}
        className={styles.nameInput}
        data-error={error ? 'true' : undefined}
        aria-label={label}
        spellCheck={false}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') finish(true);
          else if (e.key === 'Escape') finish(false);
        }}
        onBlur={() => finish(true)}
      />
      {error && <small className={styles.nameError}>{error}</small>}
    </span>
  );
}

const KIND_BADGE = { function: ['ƒ', '#f2cc8f'], class: ['C', '#e8915f'], interface: ['I', '#6fd3c0'], type: ['T', '#6fd3c0'], enum: ['E', '#6fd3c0'], variable: ['v', '#8fcbff'], model: ['M', '#5fd0c5'], heading: ['#', '#c9a0ff'], property: ['p', '#8fcbff'], generator: ['g', '#b7b7c2'], datasource: ['d', '#b7b7c2'] };

export default function FileTree({
  slug, paths, folders, active, onOpen, changeKind, problems, symbols, onGoto,
  onCreate, onRename, onDelete, onDuplicate, onDownload, onCopy, onSplit, onRefresh, reveal, building,
  tabs, unsaved, onCloseTab, timeline, onCompareHistory, onRestoreHistory, onCompareCommit,
}) {
  const tree = useMemo(() => buildTree(paths, folders), [paths, folders]);
  const [opens, setOpens] = useState(() => new Map());
  const [rootOpen, setRootOpen] = useState(true);
  const [query, setQuery] = useState('');
  const [focused, setFocused] = useState(null);
  const [renaming, setRenaming] = useState(null);
  const [creating, setCreating] = useState(null); // { parent, kind }
  const [err, setErr] = useState('');
  const [menu, setMenu] = useState(null);
  const [drop, setDrop] = useState(null);
  const [outlineOpen, setOutlineOpen] = useState(true);
  const [editorsOpen, setEditorsOpen] = useState(true);
  const [timelineOpen, setTimelineOpen] = useState(false);
  const boxRef = useRef(null);
  const dragPath = useRef(null);

  const q = query.trim();
  const fq = useDebouncedValue(q, 200); // filter the tree after a pause
  const filter = useMemo(() => {
    if (!fq) return null;
    const keep = new Set();
    for (const p of paths) {
      const name = baseName(p);
      if (name.toLowerCase().includes(fq.toLowerCase()) || fuzzy(fq, p)) {
        keep.add(p);
        for (let d = dirName(p); d; d = dirName(d)) keep.add(d);
      }
    }
    return keep;
  }, [fq, paths]);

  const isOpen = (path, depth) => {
    if (filter) return true;
    const v = opens.get(path);
    if (v != null) return v;
    return depth === 0 || (!!active && active.startsWith(`${path}/`));
  };
  const setOpen = (path, v) => setOpens((m) => new Map(m).set(path, v));

  // the folders that hold changes get a dot
  const dirty = useMemo(() => {
    const s = new Set();
    for (const p of changeKind.keys()) for (let d = dirName(p); d; d = dirName(d)) s.add(d);
    return s;
  }, [changeKind]);

  // flatten what's visible
  const rows = useMemo(() => {
    const out = [];
    const walk = (node, depth) => {
      if (creating && creating.parent === node.path) out.push({ creating: true, depth });
      for (const c of node.children) {
        if (filter && !filter.has(c.path)) continue;
        out.push({ node: c, depth });
        if (c.type === 'dir' && isOpen(c.path, depth)) walk(c, depth + 1);
      }
    };
    if (rootOpen || filter) walk(tree, 0);
    return out;
  }, [tree, filter, opens, creating, rootOpen, active]);
  const navRows = rows.filter((r) => !r.creating);

  // follow the open file
  useEffect(() => {
    if (!active) return;
    setOpens((m) => {
      const n = new Map(m);
      for (let d = dirName(active); d; d = dirName(d)) if (n.get(d) === false) n.set(d, true);
      return n;
    });
    setRootOpen(true);
    setFocused(active);
  }, [active]);

  // "Reveal in Explorer"
  useEffect(() => {
    if (!reveal?.n) return;
    setQuery('');
    setOpens((m) => {
      const n = new Map(m);
      for (let d = dirName(reveal.path); d; d = dirName(d)) n.set(d, true);
      return n;
    });
    setRootOpen(true);
    setFocused(reveal.path);
  }, [reveal?.n]);
  useEffect(() => {
    if (!focused) return;
    const el = [...(boxRef.current?.querySelectorAll('[data-path]') || [])].find((e) => e.dataset.path === focused);
    el?.scrollIntoView({ block: 'nearest' });
  }, [focused, rows.length]);

  // ─── Actions ──────────────────────────────────────────────────────
  const targetDir = () => {
    const sel = focused && (navRows.find((r) => r.node.path === focused)?.node || null);
    if (sel) return sel.type === 'dir' ? sel.path : dirName(sel.path);
    return active ? dirName(active) : '';
  };
  const startCreate = (kind, parent = targetDir()) => {
    setErr('');
    setQuery('');
    setRootOpen(true);
    for (let d = parent; d; d = dirName(d)) setOpen(d, true);
    setCreating({ parent, kind });
  };
  const submitCreate = (name) => {
    const full = [creating.parent, name.replace(/^\/+|\/+$/g, '')].filter(Boolean).join('/');
    if (/[\\:*?"<>|]/.test(name)) return setErr('Invalid characters in name'), false;
    if (paths.includes(full) || folders.has(full) || paths.some((p) => p.startsWith(`${full}/`))) return setErr('A file or folder with that name already exists'), false;
    const kind = creating.kind;
    setCreating(null);
    setErr('');
    onCreate(full, kind);
    return true;
  };
  const submitRename = (node, name) => {
    const to = [dirName(node.path), name].filter(Boolean).join('/');
    if (to === node.path) return setRenaming(null), true;
    if (/[\\/:*?"<>|]/.test(name)) return setErr('Invalid characters in name'), false;
    if (paths.includes(to) || folders.has(to) || paths.some((p) => p.startsWith(`${to}/`))) return setErr('A file or folder with that name already exists'), false;
    setRenaming(null);
    setErr('');
    onRename(node.path, to);
    return true;
  };
  const move = (from, intoDir) => {
    const to = [intoDir, baseName(from)].filter(Boolean).join('/');
    if (to === from || intoDir === from || intoDir.startsWith(`${from}/`) || dirName(from) === intoDir) return;
    if (paths.includes(to) || paths.some((p) => p.startsWith(`${to}/`))) return;
    onRename(from, to);
    setOpen(intoDir, true);
  };

  const menuFor = (node) => {
    if (!node)
      return [
        { label: 'New File', icon: FilePlus, onClick: () => startCreate('file', '') },
        { label: 'New Folder', icon: FolderPlus, onClick: () => startCreate('dir', '') },
        { divider: true },
        { label: 'Collapse All', icon: ChevronsDownUp, onClick: collapseAll },
        { label: 'Refresh', icon: RefreshCw, onClick: onRefresh },
      ];
    if (node.type === 'dir')
      return [
        { label: 'New File', icon: FilePlus, onClick: () => startCreate('file', node.path) },
        { label: 'New Folder', icon: FolderPlus, onClick: () => startCreate('dir', node.path) },
        { divider: true },
        { label: 'Rename', icon: Pencil, shortcut: 'F2', onClick: () => setRenaming(node.path) },
        { label: 'Delete', icon: Trash2, shortcut: 'Del', danger: true, onClick: () => onDelete(node.path, true) },
        { divider: true },
        { label: 'Copy Path', icon: Copy, onClick: () => onCopy(`${slug}/${node.path}`, 'Path copied') },
      ];
    return [
      { label: 'Open', onClick: () => onOpen(node.path) },
      { label: 'Open to the Side', icon: SquareSplitHorizontal, onClick: () => onSplit(node.path) },
      { label: 'Compare with Last Commit', icon: GitCompare, disabled: !changeKind.has(node.path), onClick: () => onCompareCommit(node.path) },
      { divider: true },
      { label: 'Rename', icon: Pencil, shortcut: 'F2', onClick: () => setRenaming(node.path) },
      { label: 'Duplicate', icon: Copy, onClick: () => onDuplicate(node.path) },
      { label: 'Delete', icon: Trash2, shortcut: 'Del', danger: true, onClick: () => onDelete(node.path, false) },
      { divider: true },
      { label: 'Copy Path', onClick: () => onCopy(`${slug}/${node.path}`, 'Path copied') },
      { label: 'Copy Relative Path', onClick: () => onCopy(node.path, 'Path copied') },
      { label: 'Download', icon: Download, onClick: () => onDownload(node.path) },
    ];
  };
  const collapseAll = () => {
    const m = new Map();
    const walk = (n) => n.children.forEach((c) => c.type === 'dir' && (m.set(c.path, false), walk(c)));
    walk(tree);
    setOpens(m);
  };

  // ─── Keyboard ─────────────────────────────────────────────────────
  const onKeyDown = (e) => {
    if (renaming || creating) return;
    const i = navRows.findIndex((r) => r.node.path === focused);
    const row = navRows[i];
    const go = (j) => {
      const r = navRows[Math.max(0, Math.min(navRows.length - 1, j))];
      if (r) setFocused(r.node.path);
    };
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        return go(i < 0 ? 0 : i + 1);
      case 'ArrowUp':
        e.preventDefault();
        return go(i < 0 ? 0 : i - 1);
      case 'Home':
        e.preventDefault();
        return go(0);
      case 'End':
        e.preventDefault();
        return go(navRows.length - 1);
      case 'ArrowRight':
        if (row?.node.type === 'dir') {
          e.preventDefault();
          if (!isOpen(row.node.path, row.depth)) setOpen(row.node.path, true);
          else go(i + 1);
        }
        return;
      case 'ArrowLeft':
        if (!row) return;
        e.preventDefault();
        if (row.node.type === 'dir' && isOpen(row.node.path, row.depth) && !filter) setOpen(row.node.path, false);
        else if (dirName(row.node.path)) setFocused(dirName(row.node.path));
        return;
      case 'Enter':
      case ' ':
        if (!row) return;
        e.preventDefault();
        if (row.node.type === 'dir') setOpen(row.node.path, !isOpen(row.node.path, row.depth));
        else onOpen(row.node.path);
        return;
      case 'F2':
        if (row) (e.preventDefault(), setErr(''), setRenaming(row.node.path));
        return;
      case 'Delete':
        if (row) (e.preventDefault(), onDelete(row.node.path, row.node.type === 'dir'));
        return;
      case 'ContextMenu': {
        e.preventDefault();
        const el = [...boxRef.current.querySelectorAll('[data-path]')].find((x) => x.dataset.path === focused);
        const r = el?.getBoundingClientRect();
        if (row && r) setMenu({ x: r.left + 40, y: r.bottom, node: row.node });
        return;
      }
      default:
    }
  };

  const countOf = (p) => problems.get(p);
  const markText = (txt, hay) => {
    if (!q) return txt;
    const at = txt.toLowerCase().indexOf(q.toLowerCase());
    if (at < 0) return txt;
    return (
      <>
        {txt.slice(0, at)}
        <mark>{txt.slice(at, at + q.length)}</mark>
        {txt.slice(at + q.length)}
      </>
    );
  };

  const activeRowId = focused ? `ft-row-${navRows.findIndex((r) => r.node.path === focused)}` : undefined;
  let navIndex = -1;

  return (
    <div className={styles.explorer}>
      <div className={styles.sideTitle}>
        <h2>Explorer</h2>
        <div className={styles.sideTools}>
          <button type="button" onClick={() => startCreate('file')} aria-label="New file" title="New file">
            <FilePlus size={15} />
          </button>
          <button type="button" onClick={() => startCreate('dir')} aria-label="New folder" title="New folder">
            <FolderPlus size={15} />
          </button>
          <button type="button" onClick={onRefresh} aria-label="Refresh explorer" title="Refresh">
            <RefreshCw size={14} />
          </button>
          <button type="button" onClick={collapseAll} aria-label="Collapse all folders" title="Collapse all">
            <ChevronsDownUp size={15} />
          </button>
        </div>
      </div>

      <label className={styles.searchField}>
        <Search size={14} aria-hidden="true" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === 'Escape' && setQuery('')}
          placeholder="Search files…"
          aria-label="Filter files"
          spellCheck={false}
        />
        {query && (
          <button type="button" onClick={() => setQuery('')} aria-label="Clear filter">
            <X size={13} />
          </button>
        )}
      </label>

      {tabs.length > 0 && (
        <section className={styles.openEditors} data-open={editorsOpen}>
          <button type="button" className={styles.outlineHead} onClick={() => setEditorsOpen((o) => !o)} aria-expanded={editorsOpen}>
            {editorsOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
            <Layers size={13} />
            <span>Open editors</span>
            <small>{tabs.length}</small>
          </button>
          {editorsOpen && (
            <ul>
              {tabs.map((t) => (
                <li key={t} data-active={t === active ? 'true' : undefined}>
                  <button type="button" className={styles.oeMain} onClick={() => onOpen(t)} title={t}>
                    <FileIcon path={t} size={14} />
                    <span>{baseName(t)}</span>
                    <small>{dirName(t)}</small>
                  </button>
                  <button type="button" className={styles.oeClose} onClick={() => onCloseTab(t)} aria-label={`Close ${baseName(t)}${unsaved.has(t) ? ' (unsaved changes)' : ''}`}>
                    {unsaved.has(t) ? <i /> : <X size={12} />}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <div
        ref={boxRef}
        className={styles.tree}
        role="tree"
        aria-label={`${slug} files`}
        tabIndex={0}
        aria-activedescendant={activeRowId}
        onKeyDown={onKeyDown}
        onContextMenu={(e) => {
          if (e.target.closest('[data-path]')) return;
          e.preventDefault();
          setMenu({ x: e.clientX, y: e.clientY, node: null });
        }}
        onDragOver={(e) => {
          if (!dragPath.current || e.target.closest('[data-path]')) return;
          e.preventDefault();
          setDrop('');
        }}
        onDrop={(e) => {
          if (!dragPath.current || e.target.closest('[data-path]')) return;
          e.preventDefault();
          move(dragPath.current, '');
          dragPath.current = null;
          setDrop(null);
        }}
        data-drop={drop === '' ? 'true' : undefined}
      >
        <button type="button" className={styles.treeRoot} onClick={() => setRootOpen((o) => !o)} aria-expanded={rootOpen}>
          {rootOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          <FolderIcon open={rootOpen} />
          <strong>{slug}</strong>
          <span className={styles.treeCount}>{paths.length}</span>
        </button>

        {!paths.length && !creating && <p className={styles.sideEmpty}>{building ? 'The agents are about to write the first files…' : 'No files yet — create one with the + above.'}</p>}
        {filter && !rows.length && <p className={styles.sideEmpty}>No files match “{q}”.</p>}

        {rows.map((r, idx) => {
          if (r.creating) {
            return (
              <div key={`new-${idx}`} className={styles.treeRow} style={{ paddingLeft: 12 + r.depth * 14 + 18 }}>
                {creating.kind === 'dir' ? <FolderIcon /> : <FileIcon path="new" />}
                <NameInput label={creating.kind === 'dir' ? 'New folder name' : 'New file name'} onSubmit={submitCreate} onCancel={() => (setCreating(null), setErr(''))} error={err} />
              </div>
            );
          }
          const { node, depth } = r;
          navIndex++;
          const open = node.type === 'dir' && isOpen(node.path, depth);
          const kind = changeKind.get(node.path);
          const prob = node.type === 'file' ? countOf(node.path) : null;
          const isActive = node.path === active;
          return (
            <div
              key={node.path}
              id={`ft-row-${navIndex}`}
              role="treeitem"
              aria-level={depth + 1}
              aria-expanded={node.type === 'dir' ? open : undefined}
              aria-selected={isActive}
              data-path={node.path}
              data-type={node.type}
              data-active={isActive ? 'true' : undefined}
              data-focused={focused === node.path ? 'true' : undefined}
              data-drop={drop === node.path ? 'true' : undefined}
              data-sev={prob?.error ? 'error' : prob?.warning ? 'warning' : undefined}
              className={styles.treeRow}
              style={{ paddingLeft: 12 + depth * 14 }}
              draggable={renaming !== node.path}
              onClick={() => {
                setFocused(node.path);
                boxRef.current?.focus({ preventScroll: true });
                if (node.type === 'dir') setOpen(node.path, !open);
                else onOpen(node.path);
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                setFocused(node.path);
                setMenu({ x: e.clientX, y: e.clientY, node });
              }}
              onDragStart={(e) => {
                dragPath.current = node.path;
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', node.path);
              }}
              onDragOver={(e) => {
                if (!dragPath.current) return;
                const into = node.type === 'dir' ? node.path : dirName(node.path);
                e.preventDefault();
                setDrop(into);
              }}
              onDragLeave={() => setDrop(null)}
              onDrop={(e) => {
                if (!dragPath.current) return;
                e.preventDefault();
                move(dragPath.current, node.type === 'dir' ? node.path : dirName(node.path));
                dragPath.current = null;
                setDrop(null);
              }}
              onDragEnd={() => {
                dragPath.current = null;
                setDrop(null);
              }}
            >
              {node.type === 'dir' ? (open ? <ChevronDown size={13} className={styles.chev} /> : <ChevronRight size={13} className={styles.chev} />) : <span className={styles.chevSpace} />}
              {node.type === 'dir' ? <FolderIcon open={open} /> : <FileIcon path={node.path} />}
              {renaming === node.path ? (
                <NameInput label={`Rename ${node.name}`} initial={node.name} selectBase={node.type === 'file'} onSubmit={(v) => submitRename(node, v)} onCancel={() => (setRenaming(null), setErr(''))} error={err} />
              ) : (
                <span className={styles.treeName}>{markText(node.name)}</span>
              )}
              {node.type === 'dir' && dirty.has(node.path) && <i className={styles.dirDot} aria-label="contains changes" />}
              {prob && <b className={styles.probBadge} data-sev={prob.error ? 'error' : 'warning'} title={`${prob.error || 0} errors, ${prob.warning || 0} warnings`}>{prob.error || prob.warning}</b>}
              {kind && node.type === 'file' && (
                <em className={styles.gitMark} data-kind={kind} title={kind === 'A' ? 'New file' : 'Modified'}>
                  {kind === 'A' ? 'U' : kind}
                </em>
              )}
            </div>
          );
        })}
      </div>

      <section className={styles.outline} data-open={outlineOpen}>
        <button type="button" className={styles.outlineHead} onClick={() => setOutlineOpen((o) => !o)} aria-expanded={outlineOpen}>
          {outlineOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          <ListTree size={13} />
          <span>Outline</span>
          {active && <small>{symbols.length}</small>}
        </button>
        {outlineOpen && (
          <ul className={styles.outlineList}>
            {!active && <li className={styles.sideEmpty}>Open a file to see its outline.</li>}
            {active && !symbols.length && <li className={styles.sideEmpty}>No symbols found.</li>}
            {symbols.map((s) => {
              const [letter, color] = KIND_BADGE[s.kind] || ['•', '#9a9aa5'];
              return (
                <li key={`${s.line}-${s.name}`}>
                  <button type="button" onClick={() => onGoto(s.line)} style={{ paddingLeft: 12 + (s.depth || 0) * 10 }}>
                    <i style={{ color, borderColor: color }}>{letter}</i>
                    <span>{s.name}</span>
                    <small>{s.line}</small>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className={styles.outline} data-open={timelineOpen}>
        <button type="button" className={styles.outlineHead} onClick={() => setTimelineOpen((o) => !o)} aria-expanded={timelineOpen}>
          {timelineOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          <History size={13} />
          <span>Timeline</span>
          {active && <small>{timeline.length}</small>}
        </button>
        {timelineOpen && (
          <ul className={styles.timelineList}>
            {!active && <li className={styles.sideEmpty}>Open a file to see its history.</li>}
            {active && !timeline.length && <li className={styles.sideEmpty}>No saved versions yet — they appear as you save.</li>}
            {timeline.map((e, k) => (
              <li key={e.i}>
                <span className={styles.tlDot} data-first={k === 0 ? 'true' : undefined} />
                <span className={styles.tlText}>
                  {new Date(e.t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                  <small>{k === 0 ? 'latest save' : e.i === 0 ? 'first version' : 'saved'} · {e.text.split('\n').length} lines</small>
                </span>
                <span className={styles.tlActions}>
                  <button type="button" onClick={() => onCompareHistory(e.i)} title="Compare with the current file" aria-label="Compare this version with the current file">
                    <GitCompare size={13} />
                  </button>
                  <button type="button" onClick={() => onRestoreHistory(e.i)} title="Restore this version" aria-label="Restore this version">
                    <RotateCcw size={13} />
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {menu && <ContextMenu x={menu.x} y={menu.y} items={menuFor(menu.node)} onClose={() => setMenu(null)} />}
    </div>
  );
}
