# Premium UI components — original AakaarIO components (React + Tailwind CSS).
# Accessible by default: real buttons, labels, roles and visible focus rings.

SOURCES = {
"button-group": r'''export default function ButtonGroup() {
  const base = 'inline-flex h-10 items-center gap-2 rounded-lg px-4 text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950';
  return (
    <div className="flex min-h-full flex-wrap items-center gap-3 bg-zinc-950 p-8">
      <button type="button" className={`${base} bg-white text-zinc-950 hover:bg-orange-500`}>Primary</button>
      <button type="button" className={`${base} border border-zinc-700 text-zinc-100 hover:border-zinc-500`}>Secondary</button>
      <button type="button" className={`${base} text-zinc-300 hover:bg-zinc-800`}>Ghost</button>
      <button type="button" className={`${base} bg-red-500/15 text-red-300 hover:bg-red-500/25`}>Delete</button>
      <button type="button" disabled className={`${base} cursor-not-allowed bg-zinc-800 text-zinc-500`}>Disabled</button>
      <div className="inline-flex overflow-hidden rounded-lg border border-zinc-700" role="group" aria-label="View">
        {['Day', 'Week', 'Month'].map((v, i) => (
          <button key={v} type="button" aria-pressed={i === 1} className={`h-10 px-4 text-sm ${i === 1 ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:text-white'} ${i ? 'border-l border-zinc-700' : ''}`}>{v}</button>
        ))}
      </div>
    </div>
  );
}
''',
"pill-nav": r'''import { useState } from 'react';

export default function PillNav() {
  const items = ['Build', 'Templates', 'Gallery', 'Deploy', 'Maintain'];
  const [active, setActive] = useState('Build');
  return (
    <div className="grid min-h-full place-items-center bg-black p-8">
      <nav className="flex gap-1 rounded-full border border-white/10 bg-white/5 p-1.5 backdrop-blur" aria-label="Pages">
        {items.map((it) => (
          <button key={it} type="button" onClick={() => setActive(it)} aria-current={active === it ? 'page' : undefined}
            className={`rounded-full px-5 py-2 text-sm font-medium transition-colors ${active === it ? 'border border-orange-500/60 bg-orange-500/15 text-white' : 'border border-transparent text-zinc-400 hover:text-white'}`}>
            {it}
          </button>
        ))}
      </nav>
    </div>
  );
}
''',
"sidebar": r'''import { useState } from 'react';

const NAV = ['Dashboard', 'Projects', 'Team', 'Reports', 'Settings'];

export default function Sidebar() {
  const [active, setActive] = useState('Dashboard');
  return (
    <div className="flex min-h-full bg-zinc-950 text-zinc-300">
      <aside className="flex w-60 flex-col gap-1 border-r border-zinc-800 p-4">
        <div className="mb-4 flex items-center gap-2 px-2 text-white"><span className="h-6 w-6 rounded-md bg-orange-500" /><b>Acme</b></div>
        {NAV.map((n) => (
          <button key={n} type="button" onClick={() => setActive(n)} aria-current={active === n ? 'page' : undefined}
            className={`rounded-lg px-3 py-2 text-left text-sm ${active === n ? 'bg-zinc-800 text-white' : 'hover:bg-zinc-900'}`}>{n}</button>
        ))}
        <div className="mt-auto rounded-xl border border-zinc-800 p-3 text-xs text-zinc-400">You're on the free plan. <a className="text-orange-400" href="#">Upgrade</a></div>
      </aside>
      <main className="flex-1 p-8"><h1 className="text-2xl font-semibold text-white">{active}</h1></main>
    </div>
  );
}
''',
"metric-cards": r'''const METRICS = [
  { label: 'Revenue', value: '$48,210', delta: '+12.4%', up: true },
  { label: 'Active users', value: '3,560', delta: '+4.1%', up: true },
  { label: 'Churn', value: '1.8%', delta: '-0.3%', up: true },
  { label: 'Tickets', value: '27', delta: '+9', up: false },
];

export default function MetricCards() {
  return (
    <div className="grid min-h-full grid-cols-2 content-start gap-4 bg-zinc-950 p-6 sm:grid-cols-4">
      {METRICS.map((m) => (
        <div key={m.label} className="rounded-2xl border border-zinc-800 bg-zinc-900 p-5">
          <p className="text-sm text-zinc-400">{m.label}</p>
          <p className="mt-2 text-2xl font-semibold text-white">{m.value}</p>
          <p className={`mt-1 text-xs font-medium ${m.up ? 'text-emerald-400' : 'text-rose-400'}`}>{m.delta} vs last month</p>
        </div>
      ))}
    </div>
  );
}
''',
"data-table": r'''import { useMemo, useState } from 'react';

const ROWS = [
  { name: 'Ava Patel', plan: 'Pro', mrr: 99, status: 'Active' },
  { name: 'Leo Chen', plan: 'Team', mrr: 299, status: 'Active' },
  { name: 'Mia Rossi', plan: 'Starter', mrr: 19, status: 'Trial' },
  { name: 'Noah Kim', plan: 'Pro', mrr: 99, status: 'Past due' },
  { name: 'Zara Ali', plan: 'Team', mrr: 299, status: 'Active' },
];

export default function DataTable() {
  const [q, setQ] = useState('');
  const [sort, setSort] = useState({ key: 'name', dir: 1 });
  const rows = useMemo(() => ROWS.filter((r) => r.name.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => (a[sort.key] > b[sort.key] ? 1 : -1) * sort.dir), [q, sort]);
  const th = (key, label) => (
    <th scope="col" className="px-4 py-3 text-left font-medium">
      <button type="button" onClick={() => setSort((s) => ({ key, dir: s.key === key ? -s.dir : 1 }))} className="hover:text-white">
        {label} {sort.key === key ? (sort.dir > 0 ? '↑' : '↓') : ''}
      </button>
    </th>
  );
  return (
    <div className="min-h-full bg-zinc-950 p-6">
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search customers" aria-label="Search customers"
        className="mb-4 w-64 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-white outline-none focus:border-orange-500" />
      <div className="overflow-hidden rounded-xl border border-zinc-800">
        <table className="w-full text-sm">
          <thead className="bg-zinc-900 text-zinc-400"><tr>{th('name', 'Customer')}{th('plan', 'Plan')}{th('mrr', 'MRR')}{th('status', 'Status')}</tr></thead>
          <tbody className="divide-y divide-zinc-800 text-zinc-200">
            {rows.map((r) => (
              <tr key={r.name} className="hover:bg-zinc-900/60">
                <td className="px-4 py-3">{r.name}</td><td className="px-4 py-3">{r.plan}</td><td className="px-4 py-3">${r.mrr}</td>
                <td className="px-4 py-3"><span className={`rounded-full px-2 py-0.5 text-xs ${r.status === 'Active' ? 'bg-emerald-500/15 text-emerald-300' : r.status === 'Trial' ? 'bg-sky-500/15 text-sky-300' : 'bg-rose-500/15 text-rose-300'}`}>{r.status}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <p className="p-6 text-center text-sm text-zinc-500">No customers match “{q}”.</p>}
      </div>
    </div>
  );
}
''',
"chart-widget": r'''const DATA = [32, 45, 38, 52, 61, 58, 72, 69, 80, 76, 88, 94];
const MONTHS = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];

export default function ChartWidget() {
  const max = Math.max(...DATA);
  return (
    <div className="min-h-full bg-zinc-950 p-6">
      <div className="rounded-2xl border border-zinc-800 bg-zinc-900 p-5">
        <div className="flex items-baseline justify-between"><h2 className="font-semibold text-white">Monthly revenue</h2><span className="text-sm text-emerald-400">+18% YoY</span></div>
        <div className="mt-6 flex h-48 items-end gap-2" role="img" aria-label="Bar chart of monthly revenue, rising from 32 to 94 thousand">
          {DATA.map((v, i) => (
            <div key={i} className="group flex flex-1 flex-col items-center gap-2">
              <div className="w-full rounded-t-md bg-gradient-to-t from-orange-600 to-orange-400 transition-opacity group-hover:opacity-80" style={{ height: `${(v / max) * 100}%` }} title={`$${v}k`} />
              <span className="text-[10px] text-zinc-500">{MONTHS[i]}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
''',
"search-filters": r'''import { useState } from 'react';

const TAGS = ['Design', 'Engineering', 'Marketing', 'Sales'];

export default function SearchFilters() {
  const [q, setQ] = useState('');
  const [tags, setTags] = useState(['Design']);
  const toggle = (t) => setTags((x) => (x.includes(t) ? x.filter((y) => y !== t) : [...x, t]));
  return (
    <div className="min-h-full space-y-4 bg-zinc-950 p-6">
      <label className="flex items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-900 px-4 py-3 focus-within:border-orange-500">
        <span className="text-zinc-500" aria-hidden="true">⌕</span>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search people, teams, docs…" aria-label="Search" className="flex-1 bg-transparent text-white outline-none placeholder:text-zinc-500" />
        <kbd className="rounded border border-zinc-700 px-1.5 text-xs text-zinc-500">⌘K</kbd>
      </label>
      <div className="flex flex-wrap gap-2">
        {TAGS.map((t) => (
          <button key={t} type="button" aria-pressed={tags.includes(t)} onClick={() => toggle(t)}
            className={`rounded-full border px-3 py-1.5 text-sm ${tags.includes(t) ? 'border-orange-500/60 bg-orange-500/15 text-white' : 'border-zinc-800 text-zinc-400 hover:text-white'}`}>{t}</button>
        ))}
        {tags.length > 0 && <button type="button" onClick={() => setTags([])} className="text-sm text-zinc-400 underline">Clear</button>}
      </div>
      <p className="text-sm text-zinc-500">{tags.length ? `Filtered by ${tags.join(', ')}` : 'No filters'}{q && ` · “${q}”`}</p>
    </div>
  );
}
''',
"form-validation": r'''import { useState } from 'react';

export default function SignupForm() {
  const [v, setV] = useState({ name: '', email: '', password: '' });
  const [touched, setTouched] = useState({});
  const errors = {
    name: !v.name.trim() && 'Name is required.',
    email: !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.email) && 'Enter a valid email.',
    password: v.password.length < 8 && 'Use at least 8 characters.',
  };
  const field = (k, label, type = 'text') => (
    <label className="block">
      <span className="text-sm text-zinc-300">{label}</span>
      <input type={type} value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} onBlur={() => setTouched({ ...touched, [k]: true })}
        aria-invalid={!!(touched[k] && errors[k])} aria-describedby={`${k}-err`}
        className={`mt-1 w-full rounded-lg border bg-zinc-900 px-3 py-2 text-white outline-none ${touched[k] && errors[k] ? 'border-rose-500' : touched[k] ? 'border-emerald-500' : 'border-zinc-800 focus:border-orange-500'}`} />
      <span id={`${k}-err`} className="mt-1 block min-h-[1rem] text-xs text-rose-400">{touched[k] && errors[k]}</span>
    </label>
  );
  const ok = !Object.values(errors).some(Boolean);
  return (
    <form className="min-h-full space-y-2 bg-zinc-950 p-8" onSubmit={(e) => { e.preventDefault(); setTouched({ name: 1, email: 1, password: 1 }); }}>
      {field('name', 'Full name')}{field('email', 'Email', 'email')}{field('password', 'Password', 'password')}
      <button type="submit" className={`w-full rounded-lg py-2.5 font-semibold ${ok ? 'bg-white text-zinc-950' : 'bg-zinc-800 text-zinc-400'}`}>Create account</button>
    </form>
  );
}
''',
"modal-dialog": r'''import { useEffect, useState } from 'react';

export default function ConfirmDialog() {
  const [open, setOpen] = useState(true);
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <div className="relative min-h-full bg-zinc-950 p-8">
      <button type="button" onClick={() => setOpen(true)} className="rounded-lg bg-white px-4 py-2 text-sm font-semibold text-zinc-950">Delete project</button>
      {open && (
        <div className="absolute inset-0 grid place-items-center bg-black/60 p-6 backdrop-blur-sm" onClick={() => setOpen(false)}>
          <div role="alertdialog" aria-modal="true" aria-labelledby="dlg-title" onClick={(e) => e.stopPropagation()} className="w-full max-w-sm rounded-2xl border border-zinc-800 bg-zinc-900 p-6 shadow-2xl">
            <h2 id="dlg-title" className="text-lg font-semibold text-white">Delete “Marketing site”?</h2>
            <p className="mt-2 text-sm text-zinc-400">This removes the project and its deployments. You can't undo this.</p>
            <div className="mt-6 flex justify-end gap-2">
              <button type="button" onClick={() => setOpen(false)} className="rounded-lg border border-zinc-700 px-4 py-2 text-sm text-zinc-200">Cancel</button>
              <button type="button" onClick={() => setOpen(false)} className="rounded-lg bg-rose-500 px-4 py-2 text-sm font-semibold text-white">Delete</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
''',
"drawer": r'''import { useState } from 'react';

export default function Drawer() {
  const [open, setOpen] = useState(true);
  return (
    <div className="relative min-h-full overflow-hidden bg-zinc-950 p-8">
      <button type="button" onClick={() => setOpen(true)} className="rounded-lg border border-zinc-700 px-4 py-2 text-sm text-white">Open filters</button>
      <div className={`absolute inset-0 bg-black/50 transition-opacity ${open ? 'opacity-100' : 'pointer-events-none opacity-0'}`} onClick={() => setOpen(false)} />
      <aside role="dialog" aria-label="Filters" className={`absolute inset-y-0 right-0 w-72 border-l border-zinc-800 bg-zinc-900 p-6 transition-transform ${open ? 'translate-x-0' : 'translate-x-full'}`}>
        <div className="flex items-center justify-between"><h2 className="font-semibold text-white">Filters</h2><button type="button" aria-label="Close" onClick={() => setOpen(false)} className="text-zinc-400">✕</button></div>
        {['Status', 'Owner', 'Created'].map((f) => (
          <label key={f} className="mt-5 block text-sm text-zinc-300">{f}
            <select className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-white"><option>Any</option></select>
          </label>
        ))}
        <button type="button" onClick={() => setOpen(false)} className="mt-8 w-full rounded-lg bg-white py-2 text-sm font-semibold text-zinc-950">Apply</button>
      </aside>
    </div>
  );
}
''',
"command-palette": r'''import { useMemo, useState } from 'react';

const COMMANDS = ['Create project', 'Open settings', 'Invite teammate', 'Deploy to production', 'View billing', 'Switch theme'];

export default function CommandPalette() {
  const [q, setQ] = useState('');
  const [i, setI] = useState(0);
  const list = useMemo(() => COMMANDS.filter((c) => c.toLowerCase().includes(q.toLowerCase())), [q]);
  return (
    <div className="grid min-h-full place-items-start justify-center bg-zinc-950/90 p-8">
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900 shadow-2xl" role="dialog" aria-label="Command palette">
        <input autoFocus value={q} onChange={(e) => { setQ(e.target.value); setI(0); }} placeholder="Type a command…" aria-label="Command"
          onKeyDown={(e) => { if (e.key === 'ArrowDown') setI((x) => Math.min(x + 1, list.length - 1)); if (e.key === 'ArrowUp') setI((x) => Math.max(x - 1, 0)); }}
          className="w-full border-b border-zinc-800 bg-transparent px-4 py-3 text-white outline-none" />
        <ul role="listbox" className="max-h-64 overflow-auto p-2">
          {list.map((c, n) => (
            <li key={c} role="option" aria-selected={n === i} onMouseEnter={() => setI(n)} className={`cursor-pointer rounded-lg px-3 py-2 text-sm ${n === i ? 'bg-orange-500/15 text-white' : 'text-zinc-300'}`}>{c}</li>
          ))}
          {!list.length && <li className="px-3 py-6 text-center text-sm text-zinc-500">No commands found.</li>}
        </ul>
      </div>
    </div>
  );
}
''',
"pricing-cards": r'''import { useState } from 'react';

const PLANS = [
  { name: 'Starter', m: 0, features: ['1 project', 'Community support'] },
  { name: 'Pro', m: 24, features: ['Unlimited projects', 'Custom domains', 'Priority support'], best: true },
  { name: 'Team', m: 79, features: ['Everything in Pro', 'Roles & SSO', 'Audit log'] },
];

export default function Pricing() {
  const [yearly, setYearly] = useState(true);
  return (
    <div className="min-h-full bg-zinc-950 p-8 text-center">
      <div className="inline-flex rounded-full border border-zinc-800 p-1" role="group" aria-label="Billing period">
        {['Monthly', 'Yearly'].map((p) => (
          <button key={p} type="button" aria-pressed={(p === 'Yearly') === yearly} onClick={() => setYearly(p === 'Yearly')}
            className={`rounded-full px-4 py-1.5 text-sm ${(p === 'Yearly') === yearly ? 'bg-white text-zinc-950' : 'text-zinc-400'}`}>{p}</button>
        ))}
      </div>
      <div className="mt-8 grid gap-4 sm:grid-cols-3">
        {PLANS.map((p) => (
          <div key={p.name} className={`rounded-2xl border p-6 text-left ${p.best ? 'border-orange-500 bg-orange-500/5' : 'border-zinc-800 bg-zinc-900'}`}>
            {p.best && <span className="rounded-full bg-orange-500 px-2 py-0.5 text-xs font-semibold text-black">Most popular</span>}
            <h3 className="mt-2 font-semibold text-white">{p.name}</h3>
            <p className="mt-2 text-3xl font-bold text-white">${yearly ? Math.round(p.m * 0.8) : p.m}<span className="text-sm font-normal text-zinc-400">/mo</span></p>
            <ul className="mt-4 space-y-2 text-sm text-zinc-300">{p.features.map((f) => <li key={f}>✓ {f}</li>)}</ul>
            <button type="button" className={`mt-6 w-full rounded-lg py-2 text-sm font-semibold ${p.best ? 'bg-orange-500 text-black' : 'border border-zinc-700 text-white'}`}>Choose {p.name}</button>
          </div>
        ))}
      </div>
    </div>
  );
}
''',
"toasts": r'''import { useState } from 'react';

let id = 0;
export default function Toasts() {
  const [items, setItems] = useState([]);
  const push = (kind, text) => {
    const t = { id: ++id, kind, text };
    setItems((x) => [...x, t]);
    setTimeout(() => setItems((x) => x.filter((y) => y.id !== t.id)), 4000);
  };
  const color = { success: 'border-emerald-500/40', error: 'border-rose-500/40', info: 'border-sky-500/40' };
  return (
    <div className="relative min-h-full bg-zinc-950 p-8">
      <div className="flex gap-2">
        <button type="button" onClick={() => push('success', 'Changes saved')} className="rounded-lg bg-white px-3 py-2 text-sm font-semibold text-zinc-950">Success</button>
        <button type="button" onClick={() => push('error', 'Upload failed — try again')} className="rounded-lg border border-zinc-700 px-3 py-2 text-sm text-white">Error</button>
        <button type="button" onClick={() => push('info', 'New version available')} className="rounded-lg border border-zinc-700 px-3 py-2 text-sm text-white">Info</button>
      </div>
      <div className="absolute bottom-4 right-4 flex w-72 flex-col gap-2" role="status" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={`flex items-center justify-between rounded-xl border bg-zinc-900 px-4 py-3 text-sm text-white shadow-lg ${color[t.kind]}`}>
            {t.text}<button type="button" aria-label="Dismiss" onClick={() => setItems((x) => x.filter((y) => y.id !== t.id))} className="text-zinc-500">✕</button>
          </div>
        ))}
      </div>
    </div>
  );
}
''',
"empty-skeleton": r'''import { useEffect, useState } from 'react';

export default function EmptyAndLoading() {
  const [loading, setLoading] = useState(true);
  useEffect(() => { const t = setTimeout(() => setLoading(false), 1800); return () => clearTimeout(t); }, []);
  return (
    <div className="min-h-full bg-zinc-950 p-8">
      {loading ? (
        <div className="space-y-3" aria-busy="true" aria-label="Loading">
          {[90, 70, 80].map((w, i) => <div key={i} className="h-16 animate-pulse rounded-xl bg-zinc-800/80" style={{ width: `${w}%` }} />)}
        </div>
      ) : (
        <div className="flex flex-col items-center rounded-2xl border border-dashed border-zinc-700 px-6 py-12 text-center">
          <div className="mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-orange-500/15 text-2xl text-orange-400">＋</div>
          <h2 className="font-semibold text-white">No projects yet</h2>
          <p className="mt-1 max-w-xs text-sm text-zinc-400">Create your first project to see it here.</p>
          <button type="button" onClick={() => setLoading(true)} className="mt-5 rounded-lg bg-white px-4 py-2 text-sm font-semibold text-zinc-950">New project</button>
        </div>
      )}
    </div>
  );
}
''',
"file-upload": r'''import { useState } from 'react';

export default function FileUpload() {
  const [files, setFiles] = useState([]);
  const [over, setOver] = useState(false);
  const take = (list) => setFiles((x) => [...x, ...Array.from(list).map((f) => ({ name: f.name, size: f.size }))]);
  return (
    <div className="min-h-full bg-zinc-950 p-8">
      <label onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); take(e.dataTransfer.files); }}
        className={`flex cursor-pointer flex-col items-center rounded-2xl border-2 border-dashed px-6 py-10 text-center ${over ? 'border-orange-500 bg-orange-500/5' : 'border-zinc-700'}`}>
        <span className="text-3xl text-zinc-500" aria-hidden="true">⇪</span>
        <span className="mt-2 font-medium text-white">Drop files here or click to upload</span>
        <span className="text-sm text-zinc-500">PNG, JPG or PDF up to 10 MB</span>
        <input type="file" multiple className="sr-only" onChange={(e) => take(e.target.files)} />
      </label>
      <ul className="mt-4 space-y-2">
        {files.map((f, i) => <li key={i} className="flex justify-between rounded-lg bg-zinc-900 px-4 py-2 text-sm text-zinc-200"><span>{f.name}</span><span className="text-zinc-500">{(f.size / 1024).toFixed(1)} KB</span></li>)}
      </ul>
    </div>
  );
}
''',
"profile-menu": r'''import { useState } from 'react';

export default function ProfileMenu() {
  const [open, setOpen] = useState(true);
  return (
    <div className="flex min-h-full justify-end bg-zinc-950 p-6">
      <div className="relative">
        <button type="button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)} className="flex items-center gap-2 rounded-full border border-zinc-800 p-1 pr-3 text-sm text-white">
          <span className="grid h-8 w-8 place-items-center rounded-full bg-gradient-to-br from-orange-400 to-rose-500 font-semibold">PS</span>Priya ▾
        </button>
        {open && (
          <div role="menu" className="absolute right-0 mt-2 w-56 overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900 py-1 shadow-xl">
            <p className="border-b border-zinc-800 px-4 py-3 text-xs text-zinc-400">Signed in as<br /><b className="text-sm text-white">priya@acme.dev</b></p>
            {['Profile', 'Settings', 'Billing'].map((x) => <button key={x} role="menuitem" type="button" className="block w-full px-4 py-2 text-left text-sm text-zinc-200 hover:bg-zinc-800">{x}</button>)}
            <button role="menuitem" type="button" className="block w-full border-t border-zinc-800 px-4 py-2 text-left text-sm text-rose-400 hover:bg-zinc-800">Sign out</button>
          </div>
        )}
      </div>
    </div>
  );
}
''',
"activity-timeline": r'''const EVENTS = [
  { who: 'Ava', what: 'deployed v2.4 to production', when: '2 min ago', color: 'bg-emerald-400' },
  { who: 'Leo', what: 'opened incident “Checkout errors”', when: '18 min ago', color: 'bg-rose-400' },
  { who: 'Mia', what: 'commented on the pricing page', when: '1 h ago', color: 'bg-sky-400' },
  { who: 'Noah', what: 'invited 3 teammates', when: 'Yesterday', color: 'bg-orange-400' },
];

export default function Timeline() {
  return (
    <div className="min-h-full bg-zinc-950 p-8">
      <ol className="relative border-l border-zinc-800 pl-6">
        {EVENTS.map((e, i) => (
          <li key={i} className="mb-6 last:mb-0">
            <span className={`absolute -left-[5px] mt-1.5 h-2.5 w-2.5 rounded-full ring-4 ring-zinc-950 ${e.color}`} />
            <p className="text-sm text-zinc-200"><b className="text-white">{e.who}</b> {e.what}</p>
            <time className="text-xs text-zinc-500">{e.when}</time>
          </li>
        ))}
      </ol>
    </div>
  );
}
''',
"kanban-board": r'''import { useState } from 'react';

const START = { Todo: ['Write brief', 'Pick colours'], Doing: ['Build login'], Done: ['Set up repo'] };

export default function Kanban() {
  const [cols, setCols] = useState(START);
  const [drag, setDrag] = useState(null);
  const drop = (to) => {
    if (!drag) return;
    setCols((c) => {
      const next = Object.fromEntries(Object.entries(c).map(([k, v]) => [k, v.filter((x) => x !== drag.card)]));
      next[to] = [...next[to], drag.card];
      return next;
    });
    setDrag(null);
  };
  return (
    <div className="grid min-h-full grid-cols-3 gap-4 bg-zinc-950 p-6">
      {Object.entries(cols).map(([name, cards]) => (
        <section key={name} onDragOver={(e) => e.preventDefault()} onDrop={() => drop(name)} className="rounded-2xl bg-zinc-900 p-3" aria-label={name}>
          <h2 className="mb-3 flex justify-between px-1 text-sm font-semibold text-zinc-300">{name}<span className="text-zinc-500">{cards.length}</span></h2>
          {cards.map((c) => (
            <div key={c} draggable onDragStart={() => setDrag({ card: c })} className="mb-2 cursor-grab rounded-xl border border-zinc-800 bg-zinc-950 p-3 text-sm text-white">{c}</div>
          ))}
        </section>
      ))}
    </div>
  );
}
''',
"calendar": r'''import { useState } from 'react';

export default function Calendar() {
  const [sel, setSel] = useState(14);
  const days = Array.from({ length: 35 }, (_, i) => i - 2);
  return (
    <div className="min-h-full bg-zinc-950 p-6">
      <div className="w-80 rounded-2xl border border-zinc-800 bg-zinc-900 p-4">
        <div className="mb-3 flex items-center justify-between text-white"><button type="button" aria-label="Previous month">‹</button><b>October 2026</b><button type="button" aria-label="Next month">›</button></div>
        <div className="grid grid-cols-7 gap-1 text-center text-xs text-zinc-500">{['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <span key={i}>{d}</span>)}</div>
        <div className="mt-1 grid grid-cols-7 gap-1">
          {days.map((d) => (
            <button key={d} type="button" disabled={d < 1 || d > 31} onClick={() => setSel(d)} aria-pressed={d === sel}
              className={`h-9 rounded-lg text-sm ${d < 1 || d > 31 ? 'invisible' : d === sel ? 'bg-orange-500 font-semibold text-black' : 'text-zinc-200 hover:bg-zinc-800'}`}>{d}</button>
          ))}
        </div>
      </div>
    </div>
  );
}
''',
"chat-ui": r'''import { useState } from 'react';

export default function Chat() {
  const [msgs, setMsgs] = useState([{ me: false, text: 'Hey! Is the release still on for Friday?' }, { me: true, text: 'Yes — QA signs off on Thursday.' }]);
  const [text, setText] = useState('');
  const send = (e) => { e.preventDefault(); if (!text.trim()) return; setMsgs((m) => [...m, { me: true, text }]); setText(''); };
  return (
    <div className="flex min-h-full flex-col bg-zinc-950">
      <header className="border-b border-zinc-800 px-5 py-3 text-white"><b>Leo Chen</b> <span className="text-xs text-emerald-400">● online</span></header>
      <div className="flex-1 space-y-2 p-5" aria-live="polite">
        {msgs.map((m, i) => <p key={i} className={`max-w-[75%] rounded-2xl px-4 py-2 text-sm ${m.me ? 'ml-auto bg-orange-500 text-black' : 'bg-zinc-800 text-white'}`}>{m.text}</p>)}
      </div>
      <form onSubmit={send} className="flex gap-2 border-t border-zinc-800 p-3">
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Message" aria-label="Message" className="flex-1 rounded-full bg-zinc-900 px-4 py-2 text-sm text-white outline-none" />
        <button type="submit" className="rounded-full bg-white px-4 text-sm font-semibold text-zinc-950">Send</button>
      </form>
    </div>
  );
}
''',
"ai-assistant-panel": r'''import { useState } from 'react';

const SUGGESTIONS = ['Summarise this page', 'Draft a reply', 'Find related docs'];

export default function AssistantPanel() {
  const [q, setQ] = useState('');
  const [answer, setAnswer] = useState('');
  return (
    <div className="flex min-h-full justify-end bg-zinc-950">
      <aside className="flex w-80 flex-col border-l border-zinc-800 bg-zinc-900 p-4" aria-label="AI assistant">
        <div className="flex items-center gap-2"><span className="h-7 w-7 rounded-full bg-gradient-to-br from-orange-400 to-violet-500" /><b className="text-white">Assistant</b></div>
        <p className="mt-3 text-sm text-zinc-400">Ask about this workspace. Answers cite their sources.</p>
        <div className="mt-4 flex flex-wrap gap-2">{SUGGESTIONS.map((s) => <button key={s} type="button" onClick={() => setQ(s)} className="rounded-full border border-zinc-700 px-3 py-1 text-xs text-zinc-300">{s}</button>)}</div>
        {answer && <div className="mt-4 rounded-xl bg-zinc-950 p-3 text-sm text-zinc-200">{answer}<p className="mt-2 text-xs text-zinc-500">Source: Q3 planning doc</p></div>}
        <form className="mt-auto flex gap-2 pt-4" onSubmit={(e) => { e.preventDefault(); if (q.trim()) setAnswer(`Here's what I found about “${q}”…`); }}>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask anything" aria-label="Ask the assistant" className="flex-1 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-white outline-none" />
          <button type="submit" className="rounded-lg bg-orange-500 px-3 text-sm font-semibold text-black">Ask</button>
        </form>
      </aside>
    </div>
  );
}
''',
"responsive-layout": r'''export default function AppShell() {
  return (
    <div className="flex min-h-full flex-col bg-zinc-950 text-zinc-200 md:flex-row">
      <nav className="flex gap-4 overflow-x-auto border-b border-zinc-800 px-4 py-3 text-sm md:w-56 md:flex-col md:border-b-0 md:border-r">
        {['Home', 'Inbox', 'Projects', 'Settings'].map((n) => <a key={n} href="#" className="whitespace-nowrap hover:text-white">{n}</a>)}
      </nav>
      <main className="flex-1 p-6">
        <h1 className="text-2xl font-semibold text-white">Responsive shell</h1>
        <p className="mt-1 text-sm text-zinc-400">Top tabs on phones, a sidebar from tablet up.</p>
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{[1, 2, 3, 4, 5, 6].map((n) => <div key={n} className="h-24 rounded-xl border border-zinc-800 bg-zinc-900" />)}</div>
      </main>
    </div>
  );
}
''',
}
