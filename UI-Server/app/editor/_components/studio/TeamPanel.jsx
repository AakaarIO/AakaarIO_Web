'use client';

// Team — replaces the old Share dialog in the editor.
//
//   TEAM
//   ├── Overview   stats, recent activity, quick actions
//   ├── Members    owner, who's online now, invited people (email + role)
//   ├── Projects   projects opened in this browser, the current one first
//   ├── Activity   a log of team changes
//   └── Settings   team name, default invite role, share-link access
//
// Nothing the Share dialog did is lost: Members still invites by email with
// a role, and Settings still sets link access and copies the share link.
// It reads and writes the same localStorage keys the Share dialog used
// (aakaario:share:invites / aakaario:share:link-access), so anyone invited
// before carries straight over.
//
// Front-end only, like the Share dialog was: there is no team/invitations
// backend yet, so data lives in this browser and no email is sent. The live
// "online" list is real — it comes from the canvas presence WebSocket.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  LayoutDashboard,
  Users,
  FolderKanban,
  Activity,
  Settings,
  X,
  UserPlus,
  Link2,
  Check,
  Trash2,
  Crown,
  Circle,
  Globe2,
  Lock,
  Pencil,
} from 'lucide-react';
import { useEditorActions } from './actions';
import { cx } from './ui';
import styles from './studio.module.css';
import { loadProject } from '@/lib/project';

const INVITES_KEY = 'aakaario:share:invites';
const LINK_ACCESS_KEY = 'aakaario:share:link-access';
const SETTINGS_KEY = 'aakaario:team:settings';
const ACTIVITY_KEY = 'aakaario:team:activity';
const PROJECTS_KEY = 'aakaario:team:projects';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const ROLES = { edit: 'Can edit', view: 'Can view' };
const LINK_ACCESS = {
  restricted: { label: 'Only invited people', Icon: Lock },
  view: { label: 'Anyone with the link can view', Icon: Globe2 },
  edit: { label: 'Anyone with the link can edit', Icon: Globe2 },
};

const TABS = [
  { id: 'overview', label: 'Overview', Icon: LayoutDashboard },
  { id: 'members', label: 'Members', Icon: Users },
  { id: 'projects', label: 'Projects', Icon: FolderKanban },
  { id: 'activity', label: 'Activity', Icon: Activity },
  { id: 'settings', label: 'Settings', Icon: Settings },
];

// --- storage ---------------------------------------------------------------
function read(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (raw == null) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}
function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage blocked — state still works for this visit */
  }
}
// Link access was stored as a bare string by the Share dialog, not JSON.
function readLinkAccess() {
  try {
    const v = localStorage.getItem(LINK_ACCESS_KEY);
    return LINK_ACCESS[v] ? v : 'restricted';
  } catch {
    return 'restricted';
  }
}

function timeAgo(t) {
  const s = Math.max(0, Math.round((Date.now() - t) / 1000));
  if (s < 45) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} hr${h === 1 ? '' : 's'} ago`;
  const d = Math.round(h / 24);
  return `${d} day${d === 1 ? '' : 's'} ago`;
}
function initials(text) {
  const base = String(text || '?').split('@')[0].replace(/[._-]+/g, ' ').trim();
  const parts = base.split(' ').filter(Boolean);
  return ((parts.length > 1 ? parts[0][0] + parts[1][0] : base.slice(0, 2)) || '?').toUpperCase();
}

// --- small UI pieces --------------------------------------------------------
function Avatar({ label, color, online, size = 32 }) {
  return (
    <span className="relative shrink-0">
      <span
        className="flex items-center justify-center rounded-full text-[11px] font-bold text-white"
        style={{ width: size, height: size, background: color || 'var(--s-accent)' }}
      >
        {initials(label)}
      </span>
      {online && <span className="absolute -right-0.5 -bottom-0.5 w-3 h-3 rounded-full bg-[#22c55e] border-2 border-[var(--s-pop)]" />}
    </span>
  );
}
function Card({ title, action, children, className }) {
  return (
    <section className={cx('rounded-xl border border-[var(--s-border)] bg-[var(--s-panel)]', className)}>
      {(title || action) && (
        <div className="flex items-center justify-between gap-3 px-4 h-11 border-b border-[var(--s-border)]">
          <h3 className="text-[13px] font-semibold">{title}</h3>
          {action}
        </div>
      )}
      <div className="p-4">{children}</div>
    </section>
  );
}
function Stat({ label, value, hint }) {
  return (
    <div className="p-4 rounded-xl border border-[var(--s-border)] bg-[var(--s-panel)]">
      <div className="text-[12px] text-[var(--s-muted)]">{label}</div>
      <div className="mt-1 text-[22px] font-bold tabular-nums">{value}</div>
      {hint && <div className="mt-0.5 text-[11.5px] text-[var(--s-faint)]">{hint}</div>}
    </div>
  );
}
const field =
  'h-9 px-3 rounded-lg text-[13px] bg-[var(--s-raised)] border border-[var(--s-border)] outline-none focus:border-[var(--s-accent)] text-[var(--s-text)]';
const primaryBtn =
  'inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-lg text-[13px] font-semibold bg-[var(--s-accent)] text-white hover:brightness-105 transition disabled:opacity-40';
const ghostBtn =
  'inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-lg text-[13px] font-medium border border-[var(--s-border)] hover:bg-[var(--s-hover)] transition-colors';

// --- panel ------------------------------------------------------------------
export function TeamPanel({ open, onClose, shareUrl }) {
  const a = useEditorActions();
  const [tab, setTab] = useState('overview');
  const [invites, setInvites] = useState([]);
  const [activity, setActivity] = useState([]);
  const [projects, setProjects] = useState([]);
  const [settings, setSettings] = useState({ name: 'My Team', defaultRole: 'edit' });
  const [linkAccess, setLinkAccess] = useState('restricted');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('edit');
  const [touched, setTouched] = useState(false);
  const [copied, setCopied] = useState(false);
  const emailRef = useRef(null);

  const peers = a.presence?.peers || [];
  const selfName = a.presence?.name || 'You';
  const project = loadProject();
  const projectId = project?.id || 'local';

  // Load everything fresh each time the panel opens, and record the current
  // project so the Projects tab reflects what's actually been worked on.
  useEffect(() => {
    if (!open) return undefined;
    const loaded = read(SETTINGS_KEY, null);
    const s = { name: 'My Team', defaultRole: 'edit', ...(loaded || {}) };
    setSettings(s);
    setRole(s.defaultRole);
    setInvites(read(INVITES_KEY, []).filter((i) => i && i.email));
    setActivity(read(ACTIVITY_KEY, []));
    setLinkAccess(readLinkAccess());

    const list = read(PROJECTS_KEY, []).filter((p) => p && p.id !== projectId);
    const current = {
      id: projectId,
      title: a.title || 'Untitled design',
      stage: project?.stage || 'canvas',
      pages: a.pages?.length || 1,
      frames: a.frames?.length || 0,
      updatedAt: Date.now(),
    };
    const next = [current, ...list].slice(0, 20);
    write(PROJECTS_KEY, next);
    setProjects(next);

    const onKey = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
    // Snapshot on open only; the panel doesn't need to re-run on every edit.
  }, [open]);

  const log = (text, kind = 'team') => {
    setActivity((prev) => {
      const next = [{ id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, at: Date.now(), text, kind }, ...prev].slice(0, 100);
      write(ACTIVITY_KEY, next);
      return next;
    });
  };

  const saveInvites = (next) => {
    setInvites(next);
    write(INVITES_KEY, next);
  };

  const emailValid = EMAIL_RE.test(email.trim());
  const already = invites.some((i) => i.email.toLowerCase() === email.trim().toLowerCase());

  const invite = (e) => {
    e.preventDefault();
    setTouched(true);
    if (!emailValid || already) return;
    const addr = email.trim();
    saveInvites([{ email: addr, role, invitedAt: Date.now() }, ...invites]);
    log(`Invited ${addr} · ${ROLES[role].toLowerCase()}`, 'invite');
    setEmail('');
    setTouched(false);
    emailRef.current?.focus();
  };
  const changeRole = (addr, next) => {
    saveInvites(invites.map((i) => (i.email === addr ? { ...i, role: next } : i)));
    log(`Changed ${addr} to ${ROLES[next].toLowerCase()}`, 'role');
  };
  const removeMember = (addr) => {
    saveInvites(invites.filter((i) => i.email !== addr));
    log(`Removed ${addr} from the team`, 'remove');
  };
  const setAccess = (next) => {
    setLinkAccess(next);
    try {
      localStorage.setItem(LINK_ACCESS_KEY, next);
    } catch {
      /* storage blocked */
    }
    log(`Link access set to “${LINK_ACCESS[next].label}”`, 'link');
  };
  const saveSettings = (patch, message) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    write(SETTINGS_KEY, next);
    if (message) log(message, 'settings');
  };
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl || window.location.href);
    } catch {
      /* clipboard blocked — the field still shows the link to copy by hand */
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };
  const goInvite = () => {
    setTab('members');
    setTimeout(() => emailRef.current?.focus(), 30);
  };

  const memberCount = 1 + invites.length;
  const onlineCount = 1 + peers.length;
  const recent = useMemo(() => activity.slice(0, 4), [activity]);

  if (!open) return null;

  const LinkIcon = LINK_ACCESS[linkAccess].Icon;

  const body = {
    overview: (
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Members" value={memberCount} hint={`${invites.length} invited`} />
          <Stat label="Online now" value={onlineCount} hint={peers.length ? 'on this canvas' : 'just you'} />
          <Stat label="Projects" value={projects.length} hint="in this browser" />
          <Stat label="Pages" value={a.pages?.length || 1} hint={`${a.frames?.length || 0} frames here`} />
        </div>
        <div className="grid gap-4 lg:grid-cols-[1fr_260px]">
          <Card title="Recent activity" action={<button type="button" onClick={() => setTab('activity')} className="text-[12px] font-semibold text-[var(--s-accent)] hover:underline">View all</button>}>
            {recent.length ? (
              <ul className="space-y-3">
                {recent.map((e) => (
                  <li key={e.id} className="flex items-start justify-between gap-3 text-[13px]">
                    <span>{e.text}</span>
                    <span className="shrink-0 text-[11.5px] text-[var(--s-faint)]">{timeAgo(e.at)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[13px] text-[var(--s-muted)]">No activity yet — invite someone to get started.</p>
            )}
          </Card>
          <Card title="Quick actions">
            <div className="flex flex-col gap-2">
              <button type="button" onClick={goInvite} className={primaryBtn}>
                <UserPlus size={15} /> Invite member
              </button>
              <button type="button" onClick={copyLink} className={ghostBtn}>
                {copied ? <Check size={15} /> : <Link2 size={15} />} {copied ? 'Link copied' : 'Copy share link'}
              </button>
              <p className="flex items-center gap-1.5 pt-1 text-[11.5px] text-[var(--s-muted)]">
                <LinkIcon size={12} /> {LINK_ACCESS[linkAccess].label}
              </p>
            </div>
          </Card>
        </div>
      </div>
    ),

    members: (
      <div className="space-y-4">
        <Card title="Invite people">
          <form onSubmit={invite} className="flex flex-wrap gap-2">
            <input
              ref={emailRef}
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@company.com"
              aria-label="Email address"
              className={cx(field, 'flex-1 min-w-[200px]')}
            />
            <select value={role} onChange={(e) => setRole(e.target.value)} aria-label="Role" className={cx(field, 'pr-8')}>
              {Object.entries(ROLES).map(([k, l]) => (
                <option key={k} value={k}>{l}</option>
              ))}
            </select>
            <button type="submit" className={primaryBtn} disabled={!email.trim()}>
              <UserPlus size={15} /> Invite
            </button>
          </form>
          {touched && !emailValid && <p className="mt-2 text-[12px] text-[#ef4444]">Enter a valid email address.</p>}
          {touched && emailValid && already && <p className="mt-2 text-[12px] text-[#ef4444]">That person is already on the team.</p>}
        </Card>

        <Card title={`Members · ${memberCount}`}>
          <ul className="divide-y divide-[var(--s-border)] -my-2">
            <li className="flex items-center gap-3 py-2.5">
              <Avatar label={selfName} online />
              <div className="flex-1 min-w-0">
                <div className="text-[13px] font-semibold truncate">{selfName} <span className="font-normal text-[var(--s-muted)]">(you)</span></div>
                <div className="text-[11.5px] text-[var(--s-muted)]">Online now</div>
              </div>
              <span className="inline-flex items-center gap-1 px-2 h-6 rounded-full text-[11px] font-semibold bg-[var(--s-active)] text-[var(--s-accent)]">
                <Crown size={11} /> Owner
              </span>
            </li>
            {peers.map((p) => (
              <li key={p.id} className="flex items-center gap-3 py-2.5">
                <Avatar label={p.name} color={p.color} online />
                <div className="flex-1 min-w-0">
                  <div className="text-[13px] font-semibold truncate">{p.name || 'Guest'}</div>
                  <div className="text-[11.5px] text-[var(--s-muted)]">On this canvas now</div>
                </div>
                <span className="text-[11.5px] text-[var(--s-muted)]">Guest</span>
              </li>
            ))}
            {invites.map((i) => (
              <li key={i.email} className="flex items-center gap-3 py-2.5">
                <Avatar label={i.email} color="#64748b" />
                <div className="flex-1 min-w-0">
                  <div className="text-[13px] font-semibold truncate">{i.email}</div>
                  <div className="text-[11.5px] text-[var(--s-muted)]">Invited {i.invitedAt ? timeAgo(i.invitedAt) : ''}</div>
                </div>
                <select value={i.role} onChange={(e) => changeRole(i.email, e.target.value)} aria-label={`Role for ${i.email}`} className={cx(field, 'h-8 text-[12px]')}>
                  {Object.entries(ROLES).map(([k, l]) => (
                    <option key={k} value={k}>{l}</option>
                  ))}
                </select>
                <button type="button" title={`Remove ${i.email}`} onClick={() => removeMember(i.email)} className="flex items-center justify-center w-8 h-8 rounded-lg text-[var(--s-muted)] hover:text-[#ef4444] hover:bg-[var(--s-hover)]">
                  <Trash2 size={15} />
                </button>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    ),

    projects: (
      <Card title={`Projects · ${projects.length}`}>
        <ul className="divide-y divide-[var(--s-border)] -my-2">
          {projects.map((p) => {
            const current = p.id === projectId;
            return (
              <li key={p.id} className="flex items-center gap-3 py-3">
                <span className="flex items-center justify-center w-9 h-9 rounded-lg shrink-0 bg-[var(--s-raised)] text-[var(--s-muted)]">
                  <FolderKanban size={17} />
                </span>
                <div className="flex-1 min-w-0">
                  <div className="text-[13px] font-semibold truncate">{p.title}</div>
                  <div className="text-[11.5px] text-[var(--s-muted)] capitalize">
                    {p.stage} · {p.pages} page{p.pages === 1 ? '' : 's'} · {p.frames} frame{p.frames === 1 ? '' : 's'} · {timeAgo(p.updatedAt)}
                  </div>
                </div>
                {current ? (
                  <span className="inline-flex items-center gap-1 px-2 h-6 rounded-full text-[11px] font-semibold bg-[var(--s-active)] text-[var(--s-accent)]">
                    <Circle size={7} fill="currentColor" /> Open now
                  </span>
                ) : (
                  <span className="text-[11.5px] text-[var(--s-faint)]">Last opened</span>
                )}
              </li>
            );
          })}
        </ul>
      </Card>
    ),

    activity: (
      <Card
        title={`Activity · ${activity.length}`}
        action={
          activity.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setActivity([]);
                write(ACTIVITY_KEY, []);
              }}
              className="text-[12px] font-semibold text-[var(--s-muted)] hover:text-[var(--s-text)]"
            >
              Clear
            </button>
          )
        }
      >
        {activity.length ? (
          <ol className="relative space-y-4 border-l border-[var(--s-border)] ml-1.5">
            {activity.map((e) => (
              <li key={e.id} className="relative pl-5">
                <span className="absolute -left-[5px] top-1.5 w-2.5 h-2.5 rounded-full bg-[var(--s-accent)]" />
                <div className="text-[13px]">{e.text}</div>
                <div className="text-[11.5px] text-[var(--s-faint)]">{new Date(e.at).toLocaleString('en-US')} · {timeAgo(e.at)}</div>
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-[13px] text-[var(--s-muted)]">Invites, role changes and settings changes will show up here.</p>
        )}
      </Card>
    ),

    settings: (
      <div className="space-y-4">
        <Card title="Team">
          <label className="block space-y-1.5">
            <span className="text-[12px] font-semibold text-[var(--s-muted)]">Team name</span>
            <input
              defaultValue={settings.name}
              key={settings.name}
              onBlur={(e) => {
                const v = e.target.value.trim() || 'My Team';
                if (v !== settings.name) saveSettings({ name: v }, `Renamed the team to “${v}”`);
              }}
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
              className={cx(field, 'w-full')}
            />
          </label>
          <label className="block mt-4 space-y-1.5">
            <span className="text-[12px] font-semibold text-[var(--s-muted)]">Default role for new invites</span>
            <select
              value={settings.defaultRole}
              onChange={(e) => {
                setRole(e.target.value);
                saveSettings({ defaultRole: e.target.value }, `Default invite role set to ${ROLES[e.target.value].toLowerCase()}`);
              }}
              className={cx(field, 'w-full')}
            >
              {Object.entries(ROLES).map(([k, l]) => (
                <option key={k} value={k}>{l}</option>
              ))}
            </select>
          </label>
        </Card>
        <Card title="Share link">
          <div className="space-y-1.5">
            {Object.entries(LINK_ACCESS).map(([k, { label, Icon }]) => (
              <label key={k} className={cx('flex items-center gap-3 p-2.5 rounded-lg border cursor-pointer text-[13px]', linkAccess === k ? 'border-[var(--s-accent)] bg-[var(--s-active)]' : 'border-[var(--s-border)] hover:bg-[var(--s-hover)]')}>
                <input type="radio" name="team-link-access" checked={linkAccess === k} onChange={() => setAccess(k)} className="sr-only" />
                <Icon size={15} className="text-[var(--s-muted)]" />
                <span className="flex-1">{label}</span>
                {linkAccess === k && <Check size={15} className="text-[var(--s-accent)]" />}
              </label>
            ))}
          </div>
          <div className="flex gap-2 mt-3">
            <input readOnly value={shareUrl || ''} aria-label="Share link" className={cx(field, 'flex-1 min-w-0 text-[var(--s-muted)]')} onFocus={(e) => e.currentTarget.select()} />
            <button type="button" onClick={copyLink} className={ghostBtn}>
              {copied ? <Check size={15} /> : <Link2 size={15} />} {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
        </Card>
      </div>
    ),
  }[tab];

  return (
    <div className="fixed inset-0 z-[7000] flex items-center justify-center p-3 bg-black/45" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-label="Team"
        onMouseDown={(e) => e.stopPropagation()}
        className="flex flex-col sm:flex-row w-[880px] max-w-full h-[600px] max-h-full overflow-hidden rounded-2xl border border-[var(--s-border)] bg-[var(--s-pop)] shadow-[var(--s-shadow)] text-[var(--s-text)]"
      >
        {/* Nav: a column on wide screens, a scrolling row on phones. */}
        <nav aria-label="Team sections" className="flex sm:flex-col gap-1 p-3 sm:w-[210px] shrink-0 border-b sm:border-b-0 sm:border-r border-[var(--s-border)] bg-[var(--s-panel)]">
          <div className="hidden sm:block px-2.5 pt-1 pb-3">
            <div className="text-[10.5px] font-bold tracking-[0.14em] text-[var(--s-faint)]">TEAM</div>
            <div className="flex items-center gap-1.5 mt-1 text-[14px] font-semibold truncate">
              {settings.name}
              <button type="button" title="Rename team" onClick={() => setTab('settings')} className="text-[var(--s-faint)] hover:text-[var(--s-text)]">
                <Pencil size={12} />
              </button>
            </div>
          </div>
          <div className={cx('flex sm:flex-col gap-1 overflow-x-auto', styles.hscroll)}>
            {TABS.map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                aria-current={tab === id ? 'page' : undefined}
                onClick={() => setTab(id)}
                className={cx(
                  'flex items-center gap-2.5 h-9 px-2.5 rounded-lg text-[13px] font-medium whitespace-nowrap shrink-0 transition-colors',
                  tab === id ? 'bg-[var(--s-active)] text-[var(--s-accent)]' : 'text-[var(--s-muted)] hover:text-[var(--s-text)] hover:bg-[var(--s-hover)]',
                )}
              >
                <Icon size={16} /> {label}
                {id === 'members' && <span className="ml-auto text-[11px] tabular-nums text-[var(--s-faint)]">{memberCount}</span>}
              </button>
            ))}
          </div>
        </nav>

        <div className="flex flex-col flex-1 min-w-0 min-h-0">
          <header className="flex items-center justify-between h-14 px-5 border-b border-[var(--s-border)] shrink-0">
            <h2 className="text-[15px] font-semibold">{TABS.find((t) => t.id === tab)?.label}</h2>
            <button type="button" title="Close" onClick={onClose} className="p-1.5 rounded-md hover:bg-[var(--s-hover)] text-[var(--s-muted)]">
              <X size={17} />
            </button>
          </header>
          <div className={cx('flex-1 min-h-0 p-5 overflow-y-auto', styles.scroll)}>{body}</div>
        </div>
      </div>
    </div>
  );
}
