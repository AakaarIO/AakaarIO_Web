'use client';

// Templates page sections that live in the sidebar: My Templates (create,
// export, delete), Customise (shape a template's description), Import (JSON)
// and Template Requests — plus the small Panel / Empty building blocks.
// Your own templates and requests are kept in this browser (_store.js).

import { useState } from 'react';
import { ArrowRight, Download, FileUp, Trash2, UserRound } from 'lucide-react';
import { TEMPLATE_CATEGORIES as CATEGORIES } from '../_categories';
import { normalise, store } from '../_store';
import Thumb from './Thumb';
import t from '../templates.module.css';

const ADDONS = [
  ['auth', 'Sign-in and user roles', 'with email and Google sign-in and admin / member roles'],
  ['payments', 'Payments', 'with card payments and invoices'],
  ['admin', 'Admin panel', 'with an admin panel to manage all data'],
  ['email', 'Email notifications', 'with email notifications for important events'],
  ['dark', 'Dark theme', 'in a polished dark theme'],
  ['mobile', 'Mobile-first', 'designed mobile-first'],
];

export const timeAgo = (ms) => {
  const s = Math.max(1, Math.round((Date.now() - ms) / 1000));
  return s < 60 ? 'just now' : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} d ago`;
};

export function Panel({ title, sub, actions, children }) {
  return (
    <section className={t.panel}>
      <header className={t.panelHead}>
        <div><h2>{title}</h2>{sub && <p>{sub}</p>}</div>
        {actions}
      </header>
      {children}
    </section>
  );
}

export function Empty({ icon: Icon, title, text, action }) {
  return (
    <div className={t.empty}>
      <Icon size={20} />
      <b>{title}</b>
      <p>{text}</p>
      {action && <button type="button" className={t.primary} onClick={action[1]}>{action[0]} <ArrowRight size={14} /></button>}
    </div>
  );
}

// ── My Templates: create, export, delete ────────────────────────────────────
export function MyTemplates({ data, setData, card, go }) {
  const [form, setForm] = useState(null);
  const [err, setErr] = useState('');
  const exportAll = () => {
    const blob = new Blob([JSON.stringify(data.mine.map(({ origin: _o, added: _a, ...x }) => x), null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'aakaario-templates.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  return (
    <Panel title="My Templates" sub="Your own starting points — create one, or import a template file"
      actions={<div className={t.panelActions}>
        {data.mine.length > 0 && <button type="button" className={t.ghost} onClick={exportAll}><Download size={14} /> Export</button>}
        <button type="button" className={t.primary} onClick={() => setForm({ name: '', category: CATEGORIES[0], desc: '', stack: '', prompt: '' })}>New template</button>
      </div>}>
      {form && (
        <form className={t.form} onSubmit={(e) => {
          e.preventDefault();
          const tpl = normalise(form, 'mine');
          if (!tpl) return setErr('Give it a name and describe the app in a sentence or two.');
          setData((d) => ({ ...d, mine: store.saveMine([tpl, ...d.mine]) }));
          setForm(null);
          setErr('');
          return undefined;
        }}>
          <label><span>Name</span><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Clinic booking" required /></label>
          <label><span>Category</span><select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></label>
          <label className={t.wide}><span>Short description</span><input value={form.desc} onChange={(e) => setForm({ ...form, desc: e.target.value })} placeholder="One line shown on the card" /></label>
          <label className={t.wide}><span>Tech stack (comma separated)</span><input value={form.stack} onChange={(e) => setForm({ ...form, stack: e.target.value })} placeholder="Next.js, PostgreSQL, Auth" /></label>
          <label className={t.wide}><span>What should the app do?</span><textarea rows={4} value={form.prompt} onChange={(e) => setForm({ ...form, prompt: e.target.value })} placeholder="The description the builder starts from" required /></label>
          {err && <p className={t.err}>{err}</p>}
          <div className={t.formActions}><button type="button" className={t.ghost} onClick={() => setForm(null)}>Cancel</button><button type="submit" className={t.primary}>Save template</button></div>
        </form>
      )}
      {data.mine.length ? (
        <div className={t.grid}>
          {data.mine.map((x) => (
            <div key={x.id} className={t.mineWrap}>
              {card(x)}
              <button type="button" className={t.deleteBtn} aria-label={`Delete ${x.name}`} onClick={() => window.confirm(`Delete “${x.name}”?`) && setData((d) => ({ ...d, mine: store.saveMine(d.mine.filter((m) => m.id !== x.id)), saved: store.saveSaved(d.saved.filter((s) => s !== x.id)) }))}><Trash2 size={14} /></button>
            </div>
          ))}
        </div>
      ) : !form && <Empty icon={UserRound} title="No templates of your own yet" text="Create one from scratch, customise an existing template, or import a file." action={['Customise a template', () => go('customise')]} />}
    </Panel>
  );
}

// ── Customise: shape a template's description before using it ───────────────
export function Customise({ initialId, all, use, setData, go }) {
  const [id, setId] = useState(initialId || all[0]?.id);
  const [addons, setAddons] = useState([]);
  const [notes, setNotes] = useState('');
  const [name, setName] = useState('');
  const [edited, setEdited] = useState(null);
  const [savedMsg, setSavedMsg] = useState('');
  const base = all.find((x) => x.id === id) || all[0];
  const composed = `${base.prompt.replace(/\.$/, '')}${addons.length ? `, ${ADDONS.filter(([k]) => addons.includes(k)).map(([, , p]) => p).join(', ')}` : ''}${name.trim() ? `. The app is called “${name.trim()}”` : ''}.${notes.trim() ? ` ${notes.trim()}` : ''}`;
  const prompt = edited ?? composed;
  return (
    <Panel title="Customise" sub="Start from a template, choose what to add, and send it to the builder — or keep it as your own template">
      <div className={t.customise}>
        <div className={t.form}>
          <label className={t.wide}><span>Template</span>
            <select value={base.id} onChange={(e) => { setId(e.target.value); setEdited(null); }}>{all.map((x) => <option key={x.id} value={x.id}>{x.name}{x.origin ? ' (yours)' : ''}</option>)}</select>
          </label>
          <label className={t.wide}><span>App name (optional)</span><input value={name} onChange={(e) => { setName(e.target.value); setEdited(null); }} placeholder="e.g. ClinicFlow" /></label>
          <fieldset className={t.wide}>
            <legend>Add to it</legend>
            {ADDONS.map(([k, label]) => (
              <label key={k} className={t.check}><input type="checkbox" checked={addons.includes(k)} onChange={(e) => { setAddons((xs) => (e.target.checked ? [...xs, k] : xs.filter((x) => x !== k))); setEdited(null); }} /> {label}</label>
            ))}
          </fieldset>
          <label className={t.wide}><span>Anything else?</span><textarea rows={2} value={notes} onChange={(e) => { setNotes(e.target.value); setEdited(null); }} placeholder="e.g. Show prices in rupees, and add a referral program." /></label>
          <label className={t.wide}><span>Description the builder will use (you can edit it)</span><textarea rows={6} value={prompt} onChange={(e) => setEdited(e.target.value)} /></label>
          {savedMsg && <p className={t.ok}>{savedMsg}</p>}
          <div className={t.formActions}>
            <button type="button" className={t.ghost} onClick={() => {
              const tpl = normalise({ ...base, id: '', name: name.trim() || `${base.name} (custom)`, prompt, desc: base.desc }, 'mine');
              if (!tpl) return;
              setData((d) => ({ ...d, mine: store.saveMine([tpl, ...d.mine]) }));
              setSavedMsg(`Saved “${tpl.name}” to My Templates.`);
            }}>Save to My Templates</button>
            <button type="button" className={t.primary} onClick={() => use(base, prompt)}>Use in the builder <ArrowRight size={14} /></button>
          </div>
        </div>
        <div className={t.customisePreview}>
          <Thumb template={base} large />
          <b>{name.trim() || base.name}</b>
          <small>{base.desc}</small>
          <button type="button" className={t.linkBtn} onClick={() => go('mine')}>Go to My Templates</button>
        </div>
      </div>
    </Panel>
  );
}

// ── Import: a template file (JSON) or pasted JSON ───────────────────────────
export function ImportTemplates({ setData, go }) {
  const [text, setText] = useState('');
  const [msg, setMsg] = useState(null);
  const [drag, setDrag] = useState(false);
  const take = (raw) => {
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      setMsg({ ok: false, text: 'That isn’t valid JSON.' });
      return;
    }
    const items = (Array.isArray(parsed) ? parsed : [parsed]).slice(0, 50).map((x) => normalise({ ...x, id: '' }, 'imported'));
    const good = items.filter(Boolean);
    if (!good.length) {
      setMsg({ ok: false, text: 'No usable template found — each needs at least a "name" and a "prompt" (a sentence describing the app).' });
      return;
    }
    good.forEach((g, i) => { g.id = `imp-${Date.now().toString(36)}-${i}`; });
    setData((d) => ({ ...d, mine: store.saveMine([...good, ...d.mine]) }));
    setMsg({ ok: true, text: `Imported ${good.length} template${good.length > 1 ? 's' : ''}${items.length > good.length ? ` (${items.length - good.length} skipped — missing a name or description)` : ''}.` });
    setText('');
  };
  const readFile = (file) => {
    if (!file) return;
    if (file.size > 512 * 1024) {
      setMsg({ ok: false, text: 'That file is over 512 KB.' });
      return;
    }
    file.text().then(take);
  };
  return (
    <Panel title="Import Template" sub="Bring in templates exported from AakaarIO (My Templates → Export) or written by hand">
      <label className={t.drop} data-drag={drag ? 'true' : undefined} onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={(e) => { e.preventDefault(); setDrag(false); readFile(e.dataTransfer.files?.[0]); }}>
        <FileUp size={22} />
        <b>Drop a .json file here, or click to choose</b>
        <small>One template or a list of them</small>
        <input type="file" accept="application/json,.json" onChange={(e) => readFile(e.target.files?.[0])} />
      </label>
      <div className={t.form}>
        <label className={t.wide}><span>…or paste JSON</span>
          <textarea rows={7} value={text} onChange={(e) => setText(e.target.value)} placeholder={'{\n  "name": "Clinic booking",\n  "category": "Healthcare",\n  "stack": ["Next.js", "PostgreSQL"],\n  "prompt": "A clinic booking app where patients reserve slots…"\n}'} spellCheck={false} />
        </label>
        {msg && <p className={msg.ok ? t.ok : t.err}>{msg.text}</p>}
        <div className={t.formActions}>
          {msg?.ok && <button type="button" className={t.ghost} onClick={() => go('mine')}>Open My Templates</button>}
          <button type="button" className={t.primary} disabled={!text.trim()} onClick={() => take(text)}>Import</button>
        </div>
      </div>
    </Panel>
  );
}

// ── Template requests ───────────────────────────────────────────────────────
export function Requests({ data, setData }) {
  const [form, setForm] = useState({ title: '', category: CATEGORIES[0], details: '' });
  return (
    <Panel title="Template Requests" sub="Ask for a template that isn't here yet — your requests are kept in this browser">
      <form className={t.form} onSubmit={(e) => {
        e.preventDefault();
        if (!form.title.trim()) return;
        setData((d) => ({ ...d, requests: store.saveRequests([{ id: Date.now().toString(36), ...form, title: form.title.trim().slice(0, 80), details: form.details.trim().slice(0, 600), at: Date.now() }, ...d.requests]) }));
        setForm({ title: '', category: form.category, details: '' });
      }}>
        <label><span>Template you'd like</span><input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g. Gym membership app" required /></label>
        <label><span>Category</span><select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></label>
        <label className={t.wide}><span>What should it do?</span><textarea rows={3} value={form.details} onChange={(e) => setForm({ ...form, details: e.target.value })} placeholder="Members, plans, class bookings, check-in…" /></label>
        <div className={t.formActions}><button type="submit" className={t.primary}>Add request</button></div>
      </form>
      {data.requests.length > 0 && (
        <ul className={t.requests}>
          {data.requests.map((r) => (
            <li key={r.id}>
              <div><b>{r.title}</b><small>{r.category} · {timeAgo(r.at)}</small>{r.details && <p>{r.details}</p>}</div>
              <button type="button" className={t.iconBtn} aria-label={`Remove ${r.title}`} onClick={() => setData((d) => ({ ...d, requests: store.saveRequests(d.requests.filter((x) => x.id !== r.id)) }))}><Trash2 size={14} /></button>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
