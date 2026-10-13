'use client';

/**
 * Templates — ready-made starting points for whole apps.
 *
 *   sidebar   Explore · Categories · Saved · My Templates · Recently Used ·
 *             Customise · Import · Template Requests
 *   explore   search (⌘K / Ctrl+K) · hero · category chips · sort · grid /
 *             list · filter · cards (♥ save, click for details, Use Template)
 *
 * “Use Template” hands the template's description to the builder
 * (/prompt-entry), ready to generate. Saved / recent / your own templates and
 * requests live in this browser (_store.js) — nothing here is invented: the
 * number on a card is how many times YOU used it.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowRight, ChevronRight, Clock, Download, FileUp, Filter, Heart, History, LayoutGrid, Layers, List, Menu, MessageSquarePlus, PlayCircle,
  Search, Shapes, SlidersHorizontal, Sparkles, Trash2, Upload, UserRound, X,
} from 'lucide-react';
import { setNavState } from '@/lib/navState';
import ConsoleHeader from '../prompt-entry/_components/ConsoleHeader';
import ShellGlyphs from '../prompt-entry/_components/ShellGlyphs';
import pe from '../prompt-entry/prompt-entry.module.css';
import { CATEGORIES, CATEGORY_HINT, STACKS, TEMPLATES } from './_data';
import { normalise, store } from './_store';
import Thumb from './_components/Thumb';
import t from './templates.module.css';

const SORTS = [['recommended', 'Recommended'], ['newest', 'Newest'], ['name', 'Name A–Z'], ['saved', 'Saved first'], ['used', 'Most used by you']];
const STEPS = [
  ['Pick a template', 'Start from an app that’s close to what you want.'],
  ['Make it yours', 'Customise it here, or change anything in plain words in the builder.'],
  ['Generate', 'Bolt plans it with the Blueprint agent and the specialists build the backend and UI.'],
  ['Deploy & maintain', 'Ship with Deployer.io; Maintenance.io keeps it healthy.'],
];
const ADDONS = [
  ['auth', 'Sign-in and user roles', 'with email and Google sign-in and admin / member roles'],
  ['payments', 'Payments', 'with card payments and invoices'],
  ['admin', 'Admin panel', 'with an admin panel to manage all data'],
  ['email', 'Email notifications', 'with email notifications for important events'],
  ['dark', 'Dark theme', 'in a polished dark theme'],
  ['mobile', 'Mobile-first', 'designed mobile-first'],
];
const timeAgo = (ms) => {
  const s = Math.max(1, Math.round((Date.now() - ms) / 1000));
  return s < 60 ? 'just now' : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} d ago`;
};

export default function TemplatesPage() {
  const router = useRouter();
  const [section, setSection] = useState('explore');
  const [sideOpen, setSideOpen] = useState(true);
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('All');
  const [sort, setSort] = useState('recommended');
  const [view, setView] = useState('grid');
  const [stacks, setStacks] = useState([]);
  const [savedOnly, setSavedOnly] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [preview, setPreview] = useState(null);
  const [howOpen, setHowOpen] = useState(false);
  const [custId, setCustId] = useState(null); // template opened in Customise
  const [data, setData] = useState({ saved: [], recent: {}, mine: [], requests: [] });
  const [mac, setMac] = useState(false);
  const searchRef = useRef(null);
  const chipsRef = useRef(null);
  const gridRef = useRef(null);
  const shellRef = useRef(null);

  useEffect(() => {
    const t0 = setTimeout(() => {
      setData(store.load());
      setMac(/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent));
      if (window.matchMedia('(max-width: 1000px)').matches) setSideOpen(false);
    }, 0);
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSection('explore');
        setTimeout(() => searchRef.current?.focus(), 0);
      } else if (e.key === 'Escape') {
        setPreview(null);
        setHowOpen(false);
        setFilterOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      clearTimeout(t0);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  const saved = useMemo(() => new Set(data.saved), [data.saved]);
  const all = useMemo(() => [...data.mine, ...TEMPLATES], [data.mine]);
  const byId = useMemo(() => Object.fromEntries(all.map((x) => [x.id, x])), [all]);

  const toggleSave = (id) => setData((d) => ({ ...d, saved: store.saveSaved(d.saved.includes(id) ? d.saved.filter((x) => x !== id) : [...d.saved, id]) }));
  const use = (tpl, prompt) => {
    setData((d) => ({ ...d, recent: store.used(d.recent, tpl.id) }));
    setNavState('heroPrompt', { prompt: prompt || tpl.prompt, template: tpl.id });
    router.push('/prompt-entry');
  };
  const go = (sec) => {
    setSection(sec);
    if (window.matchMedia('(max-width: 1000px)').matches) setSideOpen(false);
  };

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    let out = TEMPLATES.filter((x) => (cat === 'All' || x.category === cat)
      && (!needle || `${x.name} ${x.desc} ${x.category} ${x.stack.join(' ')} ${x.features.join(' ')}`.toLowerCase().includes(needle))
      && stacks.every((s) => x.stack.includes(s))
      && (!savedOnly || saved.has(x.id)));
    if (sort === 'newest') out = [...out].sort((a, b) => b.added - a.added);
    else if (sort === 'name') out = [...out].sort((a, b) => a.name.localeCompare(b.name));
    else if (sort === 'saved') out = [...out].sort((a, b) => Number(saved.has(b.id)) - Number(saved.has(a.id)));
    else if (sort === 'used') out = [...out].sort((a, b) => (data.recent[b.id]?.count || 0) - (data.recent[a.id]?.count || 0));
    return out;
  }, [q, cat, sort, stacks, savedOnly, saved, data.recent]);

  const filters = stacks.length + (savedOnly ? 1 : 0);
  const hero = TEMPLATES.find((x) => x.id === 'saas-dashboard') || TEMPLATES[0];
  const recentList = Object.entries(data.recent).filter(([id]) => byId[id]).sort((a, b) => b[1].at - a[1].at).map(([id, r]) => ({ ...byId[id], _used: r }));

  const card = (x) => {
    const used = data.recent[x.id]?.count || 0;
    const extra = x.stack.length - 3;
    return (
      <article key={x.id} className={t.card}>
        <button type="button" className={t.cardThumb} onClick={() => setPreview(x)} aria-label={`${x.name} — details`}>
          <Thumb template={x} />
        </button>
        {x.badge && <span className={t.cardBadge} data-badge={x.badge}>{x.badge}</span>}
        {x.origin && <span className={t.cardBadge} data-badge="Mine">{x.origin === 'imported' ? 'Imported' : 'Yours'}</span>}
        <button type="button" className={t.heart} aria-pressed={saved.has(x.id)} aria-label={saved.has(x.id) ? `Remove ${x.name} from saved` : `Save ${x.name}`} onClick={() => toggleSave(x.id)}>
          <Heart size={15} fill={saved.has(x.id) ? 'currentColor' : 'none'} />
        </button>
        <div className={t.cardBody}>
          <h3><button type="button" onClick={() => setPreview(x)}>{x.name}</button></h3>
          <p>{x.desc}</p>
          <div className={t.tags}>
            {x.stack.slice(0, 3).map((s) => <span key={s}>{s}</span>)}
            {extra > 0 && <span title={x.stack.slice(3).join(', ')}>+{extra}</span>}
          </div>
          <div className={t.cardFoot}>
            <span className={t.stat} title={used ? `You used this template ${used} time${used > 1 ? 's' : ''}` : `${x.pages.length} pages included`}>
              {used ? <><History size={14} /> {used}× used</> : <><Layers size={14} /> {x.pages.length || '—'} pages</>}
            </span>
            <button type="button" className={t.useBtn} onClick={() => use(x)}>Use Template <ArrowRight size={14} /></button>
          </div>
        </div>
      </article>
    );
  };

  const NAV = [
    ['explore', 'Explore Templates', LayoutGrid],
    ['categories', 'Categories', Shapes],
    ['saved', 'Saved Templates', Heart],
    ['mine', 'My Templates', UserRound],
    ['recent', 'Recently Used', Clock],
    ['customise', 'Customise', SlidersHorizontal],
    ['import', 'Import Template', Upload],
  ];

  return (
    <div className={`${pe.root} ${t.page}`}>
      <ConsoleHeader />
      <div ref={shellRef} className={t.shell}>
        {/* the same backdrop as Build.io / Maintenance.io: glow, dot grid, code glyphs */}
        <div className={pe.glow} aria-hidden="true" />
        <div className={pe.grid} aria-hidden="true" />
        <ShellGlyphs rootRef={shellRef} />
      <div className={t.layout} data-side={sideOpen ? 'open' : 'closed'}>
        <aside className={`${t.side} ${pe.glass}`} aria-label="Templates">
          <div className={t.sideHead}>
            <span>Templates</span>
            <button type="button" className={t.iconBtn} onClick={() => setSideOpen(false)} aria-label="Close the sidebar"><X size={15} /></button>
          </div>
          <nav className={t.sideNav}>
            {NAV.map(([id, label, Icon]) => (
              <button key={id} type="button" aria-current={section === id ? 'page' : undefined} onClick={() => go(id)}>
                <Icon size={17} aria-hidden="true" /> {label}
                {id === 'saved' && data.saved.length > 0 && <small>{data.saved.length}</small>}
                {id === 'mine' && data.mine.length > 0 && <small>{data.mine.length}</small>}
              </button>
            ))}
            <hr />
            <button type="button" aria-current={section === 'requests' ? 'page' : undefined} onClick={() => go('requests')}>
              <MessageSquarePlus size={17} aria-hidden="true" /> Template Requests
              {data.requests.length > 0 && <em>{data.requests.length}</em>}
            </button>
          </nav>
        </aside>

        <main className={t.main}>
          <div className={t.toolbar}>
            {!sideOpen && <button type="button" className={t.iconBtnLg} onClick={() => setSideOpen(true)} aria-label="Open the sidebar"><Menu size={17} /></button>}
            <label className={t.search}>
              <Search size={15} aria-hidden="true" />
              <input ref={searchRef} value={q} onChange={(e) => { setQ(e.target.value); setSection('explore'); }} placeholder="Search templates (e.g. CRM, SaaS, e-commerce…)" aria-label="Search templates" />
              {q ? <button type="button" onClick={() => setQ('')} aria-label="Clear search"><X size={13} /></button> : <kbd>{mac ? '⌘' : 'Ctrl'} K</kbd>}
            </label>
            <button type="button" className={t.savedBtn} aria-pressed={section === 'saved'} onClick={() => go(section === 'saved' ? 'explore' : 'saved')}>
              <Heart size={14} fill={section === 'saved' ? 'currentColor' : 'none'} /> Saved
            </button>
          </div>

          {section === 'explore' && (
            <>
              <section className={t.hero}>
                <div className={t.heroText}>
                  <span className={t.badge}>Templates &amp; Gallery</span>
                  <h1>Build faster with ready-made templates</h1>
                  <p>Explore production-ready starting points. Customise them in plain words, generate full-stack apps, and deploy in minutes with AakaarIO.</p>
                  <div className={t.heroActions}>
                    <button type="button" className={t.primary} onClick={() => gridRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>Explore Templates <ArrowRight size={15} /></button>
                    <button type="button" className={t.ghost} onClick={() => setHowOpen(true)}><PlayCircle size={15} /> How it works</button>
                  </div>
                </div>
                <div className={t.heroArt} aria-hidden="true">
                  <div className={t.heroBack}><Thumb template={TEMPLATES.find((x) => x.id === 'ecommerce-store') || TEMPLATES[1]} /></div>
                  <div className={t.heroMain}><Thumb template={hero} large /></div>
                  <div className={t.heroCard}>
                    <b>{hero.name}</b>
                    <small>{hero.desc}</small>
                    <span className={t.heroUse}>Use Template <ArrowRight size={12} /></span>
                  </div>
                  <span className={t.heroNote}>Turn this template<br />into your app ↘</span>
                  <div className={t.heroStack}>{['N', '▲', '◎', '≡', '☁'].map((x) => <i key={x}>{x}</i>)}</div>
                </div>
              </section>

              <div className={t.chipsRow}>
                <div className={t.chips} ref={chipsRef} role="tablist" aria-label="Categories">
                  {CATEGORIES.map((c) => <button key={c} type="button" role="tab" aria-selected={cat === c} onClick={() => setCat(c)}>{c}</button>)}
                </div>
                <button type="button" className={t.chipsMore} aria-label="More categories" onClick={() => chipsRef.current?.scrollBy({ left: 240, behavior: 'smooth' })}><ChevronRight size={16} /></button>
              </div>

              <div className={t.controls} ref={gridRef}>
                <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort templates">
                  {SORTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </select>
                <span className={t.count}>{list.length} template{list.length === 1 ? '' : 's'}</span>
                <div className={t.viewToggle} role="group" aria-label="Layout">
                  <button type="button" aria-pressed={view === 'grid'} onClick={() => setView('grid')} aria-label="Grid view"><LayoutGrid size={15} /></button>
                  <button type="button" aria-pressed={view === 'list'} onClick={() => setView('list')} aria-label="List view"><List size={15} /></button>
                </div>
                <div className={t.filterWrap}>
                  <button type="button" className={t.filterBtn} aria-expanded={filterOpen} onClick={() => setFilterOpen((v) => !v)}><Filter size={14} /> Filter{filters ? ` · ${filters}` : ''}</button>
                  {filterOpen && (
                    <div className={t.filterPop} role="dialog" aria-label="Filter templates">
                      <b>Tech stack</b>
                      {STACKS.map((s) => (
                        <label key={s}><input type="checkbox" checked={stacks.includes(s)} onChange={(e) => setStacks((xs) => (e.target.checked ? [...xs, s] : xs.filter((x) => x !== s)))} /> {s}</label>
                      ))}
                      <b>Show</b>
                      <label><input type="checkbox" checked={savedOnly} onChange={(e) => setSavedOnly(e.target.checked)} /> Saved only</label>
                      <button type="button" className={t.linkBtn} onClick={() => { setStacks([]); setSavedOnly(false); }} disabled={!filters}>Clear filters</button>
                    </div>
                  )}
                </div>
              </div>

              {!list.length ? (
                <Empty icon={Sparkles} title="No template matches" text="Try another search or category — or ask for the template you need." action={['Request a template', () => go('requests')]} />
              ) : (
                <div className={view === 'grid' ? t.grid : t.listView}>{list.map(card)}</div>
              )}
            </>
          )}

          {section === 'categories' && (
            <Panel title="Categories" sub="Browse by the kind of app you're building">
              <div className={t.catGrid}>
                {CATEGORIES.filter((c) => c !== 'All').map((c) => {
                  const n = TEMPLATES.filter((x) => x.category === c).length;
                  const sample = TEMPLATES.find((x) => x.category === c);
                  return (
                    <button key={c} type="button" className={t.catTile} disabled={!n} onClick={() => { setCat(c); setSection('explore'); }}>
                      {sample && <div className={t.catThumb}><Thumb template={sample} /></div>}
                      <b>{c}</b>
                      <small>{CATEGORY_HINT[c]} · {n ? `${n} template${n > 1 ? 's' : ''}` : 'coming soon'}</small>
                    </button>
                  );
                })}
              </div>
            </Panel>
          )}

          {section === 'saved' && (
            <Panel title="Saved Templates" sub="Templates you ♥ — kept in this browser">
              {data.saved.filter((id) => byId[id]).length ? <div className={t.grid}>{data.saved.filter((id) => byId[id]).map((id) => card(byId[id]))}</div>
                : <Empty icon={Heart} title="Nothing saved yet" text="Tap the ♥ on any template to keep it here." action={['Explore templates', () => go('explore')]} />}
            </Panel>
          )}

          {section === 'recent' && (
            <Panel title="Recently Used" sub="Templates you opened in the builder, newest first">
              {recentList.length ? (
                <ul className={t.recent}>
                  {recentList.map((x) => (
                    <li key={x.id}>
                      <div className={t.recentThumb}><Thumb template={x} /></div>
                      <div className={t.recentText}><b>{x.name}</b><small>Used {x._used.count}× · last {timeAgo(x._used.at)}</small></div>
                      <button type="button" className={t.useBtn} onClick={() => use(x)}>Use again <ArrowRight size={14} /></button>
                    </li>
                  ))}
                </ul>
              ) : <Empty icon={Clock} title="No templates used yet" text="When you use a template it shows up here." action={['Explore templates', () => go('explore')]} />}
            </Panel>
          )}

          {section === 'mine' && <MyTemplates data={data} setData={setData} card={card} go={go} />}
          {section === 'customise' && <Customise key={custId || 'first'} initialId={custId} all={all} use={use} setData={setData} go={go} />}
          {section === 'import' && <ImportTemplates setData={setData} go={go} />}
          {section === 'requests' && <Requests data={data} setData={setData} />}
        </main>
      </div>
      </div>

      {preview && (
        <div className={t.backdrop} onClick={() => setPreview(null)} role="presentation">
          <div className={t.modal} role="dialog" aria-modal="true" aria-label={`${preview.name} details`} onClick={(e) => e.stopPropagation()}>
            <button type="button" className={t.close} onClick={() => setPreview(null)} aria-label="Close"><X size={16} /></button>
            <div className={t.modalThumb}><Thumb template={preview} large /></div>
            <div className={t.modalBody}>
              <span className={t.badge}>{preview.category}</span>
              <h2>{preview.name}</h2>
              <p>{preview.desc}</p>
              <div className={t.modalCols}>
                <div><b>Pages</b><ul>{preview.pages.map((p) => <li key={p}>{p}</li>)}</ul></div>
                <div><b>Includes</b><ul>{preview.features.map((f) => <li key={f}>{f}</li>)}</ul></div>
              </div>
              <div className={t.tags}>{preview.stack.map((s) => <span key={s}>{s}</span>)}</div>
              <p className={t.modalNote}>“{preview.prompt}”</p>
              <div className={t.modalActions}>
                <button type="button" className={t.ghost} onClick={() => toggleSave(preview.id)}><Heart size={14} fill={saved.has(preview.id) ? 'currentColor' : 'none'} /> {saved.has(preview.id) ? 'Saved' : 'Save'}</button>
                <button type="button" className={t.ghost} onClick={() => { setCustId(preview.id); setPreview(null); setSection('customise'); }}><SlidersHorizontal size={14} /> Customise</button>
                <button type="button" className={t.primary} onClick={() => use(preview)}>Use Template <ArrowRight size={14} /></button>
              </div>
            </div>
          </div>
        </div>
      )}

      {howOpen && (
        <div className={t.backdrop} onClick={() => setHowOpen(false)} role="presentation">
          <div className={`${t.modal} ${t.howModal}`} role="dialog" aria-modal="true" aria-label="How templates work" onClick={(e) => e.stopPropagation()}>
            <button type="button" className={t.close} onClick={() => setHowOpen(false)} aria-label="Close"><X size={16} /></button>
            <h2>How it works</h2>
            <ol className={t.steps}>{STEPS.map(([h, d], i) => <li key={h}><span>{i + 1}</span><div><b>{h}</b><p>{d}</p></div></li>)}</ol>
            <button type="button" className={t.primary} onClick={() => { setHowOpen(false); gridRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}>Explore Templates <ArrowRight size={14} /></button>
          </div>
        </div>
      )}
    </div>
  );
}

function Panel({ title, sub, actions, children }) {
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

function Empty({ icon: Icon, title, text, action }) {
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
function MyTemplates({ data, setData, card, go }) {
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
        <button type="button" className={t.primary} onClick={() => setForm({ name: '', category: 'SaaS', desc: '', stack: '', prompt: '' })}>New template</button>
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
          <label><span>Category</span><select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>{CATEGORIES.filter((c) => c !== 'All').map((c) => <option key={c}>{c}</option>)}</select></label>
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
function Customise({ initialId, all, use, setData, go }) {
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
function ImportTemplates({ setData, go }) {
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
function Requests({ data, setData }) {
  const [form, setForm] = useState({ title: '', category: 'SaaS', details: '' });
  return (
    <Panel title="Template Requests" sub="Ask for a template that isn't here yet — your requests are kept in this browser">
      <form className={t.form} onSubmit={(e) => {
        e.preventDefault();
        if (!form.title.trim()) return;
        setData((d) => ({ ...d, requests: store.saveRequests([{ id: Date.now().toString(36), ...form, title: form.title.trim().slice(0, 80), details: form.details.trim().slice(0, 600), at: Date.now() }, ...d.requests]) }));
        setForm({ title: '', category: form.category, details: '' });
      }}>
        <label><span>Template you'd like</span><input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g. Gym membership app" required /></label>
        <label><span>Category</span><select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>{CATEGORIES.filter((c) => c !== 'All').map((c) => <option key={c}>{c}</option>)}</select></label>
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
