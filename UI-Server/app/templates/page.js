'use client';

/**
 * Templates — complete starting points for apps and websites.
 *
 * The catalog comes from the API (API-Server/app/catalog): search across
 * names, categories, features and use cases; category, style, framework,
 * device and free / premium filters; recommended / newest / popular / name
 * sorting; real counts; progressive "Load more" paging. Favorites and recently
 * viewed are kept on your account when you're signed in (in this browser
 * otherwise). "Popular" and the use counts come only from real usage.
 *
 * Use Template → asks where the template should go → starts a new Build
 * project from the template's description (the template itself is never
 * changed) → records the use → opens Build, which shows the new project.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowRight, ChevronRight, Clock, Filter, Heart, LayoutGrid, List, Menu, MessageSquarePlus, Monitor, PlayCircle, Search, Shapes, SlidersHorizontal,
  Smartphone, Sparkles, Tablet, Upload, UserRound, X,
} from 'lucide-react';
import { catalog } from '@/lib/catalog';
import { setNavState } from '@/lib/navState';
import { loadProject } from '@/lib/project';
import ConsoleHeader from '../prompt-entry/_components/ConsoleHeader';
import ShellGlyphs from '../prompt-entry/_components/ShellGlyphs';
import pe from '../prompt-entry/prompt-entry.module.css';
import { CATEGORY_HINT, TEMPLATE_CATEGORIES } from './_categories';
import { store } from './_store';
import { Customise, Empty, ImportTemplates, MyTemplates, Panel, Requests, timeAgo } from './_components/Sections';
import { DotGridCards } from '@/components/common/DotGridSkeleton';
import Thumb from './_components/Thumb';
import t from './templates.module.css';

const SORTS = [['recommended', 'Recommended'], ['newest', 'Newest'], ['popular', 'Popular'], ['name', 'Name A–Z']];
const PAGE = 24;
const STEPS = [
  ['Pick a template', 'Start from an app that’s close to what you want.'],
  ['Make it yours', 'Customise it here, or change anything in plain words in the builder.'],
  ['Generate', 'Bolt plans it with the Blueprint agent and the specialists build the backend and UI.'],
  ['Deploy & maintain', 'Ship with Deployer.io; Maintenance.io keeps it healthy.'],
];
const DEVICE_ICON = { desktop: Monitor, tablet: Tablet, mobile: Smartphone };

/** API template → the card / thumbnail shape (your own templates already have it). */
const toCard = (x) => (x.origin ? x : {
  ...x, desc: x.description, stack: x.frameworks || [], preview: x.preview?.kind || 'dashboard', tone: x.preview?.tone || 'dark',
});

export default function TemplatesPage() {
  const router = useRouter();
  const [section, setSection] = useState('explore');
  const [sideOpen, setSideOpen] = useState(true);
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  const [cat, setCat] = useState('');
  const [style, setStyle] = useState('');
  const [framework, setFramework] = useState('');
  const [tier, setTier] = useState('');
  const [device, setDevice] = useState('');
  const [sort, setSort] = useState('recommended');
  const [view, setView] = useState('grid');
  const [filterOpen, setFilterOpen] = useState(false);
  const [list, setList] = useState({ items: [], total: 0, page: 0, pages: 1, facets: {}, catalog_size: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [all, setAll] = useState([]); // the whole catalog (Categories counts, Customise, saved, recent)
  const [preview, setPreview] = useState(null);
  const [using, setUsing] = useState(null);
  const [howOpen, setHowOpen] = useState(false);
  const [custId, setCustId] = useState(null);
  const [local, setLocal] = useState({ saved: [], recent: {}, mine: [], requests: [] });
  const [favs, setFavs] = useState(null); // favorites on your account (signed in) — null = this browser's
  const [serverRecent, setServerRecent] = useState([]);
  const [mac, setMac] = useState(false);
  const searchRef = useRef(null);
  const chipsRef = useRef(null);
  const gridRef = useRef(null);
  const shellRef = useRef(null);

  // ── first load: this browser's data, the full catalog, your favorites / recent ──
  const refreshMine = useCallback(async () => {
    if (!catalog.signedIn()) return;
    try {
      const [f, r] = await Promise.all([catalog.favorites(), catalog.recent('template')]);
      setFavs(f.items.filter((x) => x.kind === 'template').map((x) => x.id));
      setServerRecent(r.items);
    } catch {
      setFavs(null);
    }
  }, []);
  useEffect(() => {
    const t0 = setTimeout(async () => {
      setLocal(store.load());
      setMac(/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent));
      if (window.matchMedia('(max-width: 1000px)').matches) setSideOpen(false);
      try {
        const r = await catalog.templates({ page_size: 60 });
        setAll(r.items);
      } catch {
        /* the explore list shows the error */
      }
      refreshMine();
    }, 0);
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSection('explore');
        setTimeout(() => searchRef.current?.focus(), 0);
      } else if (e.key === 'Escape') {
        setPreview(null);
        setUsing(null);
        setHowOpen(false);
        setFilterOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      clearTimeout(t0);
      window.removeEventListener('keydown', onKey);
    };
  }, [refreshMine]);

  // ── the explore list, from the API ──
  useEffect(() => {
    const id = setTimeout(() => setDebounced(q.trim()), 250);
    return () => clearTimeout(id);
  }, [q]);
  const params = useMemo(() => ({ q: debounced, category: cat, style, framework, tier, device, sort, page_size: PAGE }), [debounced, cat, style, framework, tier, device, sort]);
  useEffect(() => {
    const ctl = new AbortController();
    const t0 = setTimeout(async () => {
      setLoading(true);
      try {
        const r = await catalog.templates({ ...params, page: 1 }, ctl.signal);
        setList(r);
        setError(null);
      } catch (e) {
        if (e?.name !== 'AbortError') setError(e);
      } finally {
        if (!ctl.signal.aborted) setLoading(false);
      }
    }, 0);
    return () => {
      clearTimeout(t0);
      ctl.abort();
    };
  }, [params]);
  const loadMore = async () => {
    setLoading(true);
    try {
      const r = await catalog.templates({ ...params, page: list.page + 1 });
      setList((l) => ({ ...r, items: [...l.items, ...r.items] }));
    } catch (e) {
      setError(e);
    } finally {
      setLoading(false);
    }
  };

  const saved = useMemo(() => new Set(favs ?? local.saved), [favs, local.saved]);
  const byId = useMemo(() => Object.fromEntries([...local.mine, ...all.map(toCard)].map((x) => [x.id, x])), [local.mine, all]);

  const toggleSave = async (id) => {
    const isMine = !!byId[id]?.origin;
    if (favs !== null && !isMine) {
      try {
        const r = saved.has(id) ? await catalog.unsave('template', id) : await catalog.save('template', id);
        setFavs(r.items.filter((x) => x.kind === 'template').map((x) => x.id));
      } catch (e) {
        setError(e);
      }
      return;
    }
    setLocal((d) => ({ ...d, saved: store.saveSaved(d.saved.includes(id) ? d.saved.filter((x) => x !== id) : [...d.saved, id]) }));
  };
  const openPreview = (x) => {
    setPreview(x);
    if (!x.origin) catalog.track('template', x.id, 'view').then(() => refreshMine());
  };
  const start = (tpl, prompt) => setUsing({ tpl, prompt: prompt || tpl.prompt });
  const go = (sec) => {
    setSection(sec);
    if (window.matchMedia('(max-width: 1000px)').matches) setSideOpen(false);
  };
  const filters = [style, framework, tier, device].filter(Boolean).length;
  const hero = byId['saas-dashboard'] || (list.items[0] ? toCard(list.items[0]) : null);

  const card = (raw) => {
    const x = toCard(raw);
    const extra = (x.stack || []).length - 3;
    const mineUses = local.recent[x.id]?.count || 0;
    return (
      <article key={x.id} className={t.card}>
        <button type="button" className={t.cardThumb} onClick={() => openPreview(x)} aria-label={`Preview ${x.name}`}>
          <Thumb template={x} />
        </button>
        {x.badge && <span className={t.cardBadge} data-badge={x.badge}>{x.badge}</span>}
        {x.origin && <span className={t.cardBadge} data-badge="Mine">{x.origin === 'imported' ? 'Imported' : 'Yours'}</span>}
        <button type="button" className={t.heart} aria-pressed={saved.has(x.id)} aria-label={saved.has(x.id) ? `Remove ${x.name} from favorites` : `Save ${x.name} to favorites`} onClick={() => toggleSave(x.id)}>
          <Heart size={15} fill={saved.has(x.id) ? 'currentColor' : 'none'} />
        </button>
        <div className={t.cardBody}>
          <h3><button type="button" onClick={() => openPreview(x)}>{x.name}</button></h3>
          <p>{x.desc}</p>
          <div className={t.cardMetaRow}>
            <span>{x.category}{x.style ? ` · ${x.style}` : ''}</span>
            {x.responsive?.length > 0 && (
              <span className={t.devices} title={`Works on ${x.responsive.join(', ')}`}>
                {x.responsive.map((d) => { const I = DEVICE_ICON[d]; return I ? <I key={d} size={12} aria-hidden="true" /> : null; })}
                <span className={t.srOnly}>Works on {x.responsive.join(', ')}</span>
              </span>
            )}
            {x.tier && <span className={t.tier} data-tier={x.tier}>{x.tier === 'premium' ? 'Premium' : 'Free'}</span>}
          </div>
          <div className={t.tags}>
            {(x.stack || []).slice(0, 3).map((s) => <span key={s}>{s}</span>)}
            {extra > 0 && <span title={x.stack.slice(3).join(', ')}>+{extra}</span>}
          </div>
          <div className={t.cardFoot}>
            <span className={t.stat} title={x.uses ? 'Times this template was used on AakaarIO' : 'What the template includes'}>
              {x.uses ? `${x.uses}× used` : mineUses ? `You used it ${mineUses}×` : `${(x.pages || []).length || '—'} pages · ${(x.features || []).length} features`}
            </span>
            <div className={t.footActions}>
              <button type="button" className={t.ghostSm} onClick={() => openPreview(x)}>Preview</button>
              <button type="button" className={t.useBtn} onClick={() => start(x)}>Use <ArrowRight size={14} /></button>
            </div>
          </div>
        </div>
      </article>
    );
  };

  const NAV = [['explore', 'Explore Templates', LayoutGrid], ['categories', 'Categories', Shapes], ['saved', 'Saved Templates', Heart], ['mine', 'My Templates', UserRound], ['recent', 'Recently Viewed', Clock], ['customise', 'Customise', SlidersHorizontal], ['import', 'Import Template', Upload]];
  const savedList = [...saved].map((id) => byId[id]).filter(Boolean);
  const recentList = (serverRecent.length
    ? serverRecent.map((r) => ({ ...byId[r.id], _r: r }))
    : Object.entries(local.recent).sort((a, b) => b[1].at - a[1].at).map(([id, r]) => ({ ...byId[id], _r: { action: 'use', at: new Date(r.at).toISOString() } }))
  ).filter((x) => x.id);

  return (
    <div className={`${pe.root} ${t.page}`}>
      <ConsoleHeader />
      <div ref={shellRef} className={t.shell}>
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
                  {id === 'saved' && saved.size > 0 && <small>{saved.size}</small>}
                  {id === 'mine' && local.mine.length > 0 && <small>{local.mine.length}</small>}
                </button>
              ))}
              <hr />
              <button type="button" aria-current={section === 'requests' ? 'page' : undefined} onClick={() => go('requests')}>
                <MessageSquarePlus size={17} aria-hidden="true" /> Template Requests
                {local.requests.length > 0 && <em>{local.requests.length}</em>}
              </button>
            </nav>
          </aside>

          <main className={t.main}>
            <div className={t.toolbar}>
              {!sideOpen && <button type="button" className={t.iconBtnLg} onClick={() => setSideOpen(true)} aria-label="Open the sidebar"><Menu size={17} /></button>}
              <label className={t.search}>
                <Search size={15} aria-hidden="true" />
                <input ref={searchRef} value={q} onChange={(e) => { setQ(e.target.value); setSection('explore'); }} placeholder="Search by name, feature or use case…" aria-label="Search templates" />
                {q ? <button type="button" onClick={() => setQ('')} aria-label="Clear search"><X size={13} /></button> : <kbd>{mac ? '⌘' : 'Ctrl'} K</kbd>}
              </label>
              <button type="button" className={t.savedBtn} aria-pressed={section === 'saved'} onClick={() => go(section === 'saved' ? 'explore' : 'saved')}>
                <Heart size={14} fill={section === 'saved' ? 'currentColor' : 'none'} /> Saved
              </button>
            </div>

            {error && (
              <div className={t.errorBox} role="alert">
                <span>{error.message}</span>
                {error.code === 'SIGNED_OUT' && <button type="button" className={t.linkBtn} onClick={() => router.push('/login?next=/templates')}>Sign in</button>}
                <button type="button" className={t.linkBtn} onClick={() => setError(null)}>Dismiss</button>
              </div>
            )}

            {section === 'explore' && (
              <>
                <section className={t.hero}>
                  <div className={t.heroText}>
                    <span className={t.badge}>Templates</span>
                    <h1>Build faster with ready-made templates</h1>
                    <p>{list.catalog_size ? `${list.catalog_size} starting points across ${TEMPLATE_CATEGORIES.length} categories.` : 'Production-ready starting points.'} Customise them in plain words, generate full-stack apps, and deploy with AakaarIO.</p>
                    <div className={t.heroActions}>
                      <button type="button" className={t.primary} onClick={() => gridRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>Explore Templates <ArrowRight size={15} /></button>
                      <button type="button" className={t.ghost} onClick={() => setHowOpen(true)}><PlayCircle size={15} /> How it works</button>
                    </div>
                  </div>
                  {hero && (
                    <div className={t.heroArt} aria-hidden="true">
                      <div className={t.heroBack}><Thumb template={byId['ecommerce-store'] || hero} /></div>
                      <div className={t.heroMain}><Thumb template={hero} large /></div>
                      <div className={t.heroCard}><b>{hero.name}</b><small>{hero.desc}</small><span className={t.heroUse}>Use Template <ArrowRight size={12} /></span></div>
                      <span className={t.heroNote}>Turn this template<br />into your app ↘</span>
                    </div>
                  )}
                </section>

                <div className={t.chipsRow}>
                  <div className={t.chips} ref={chipsRef} role="tablist" aria-label="Categories">
                    <button type="button" role="tab" aria-selected={!cat} onClick={() => setCat('')}>All</button>
                    {TEMPLATE_CATEGORIES.map((c) => <button key={c} type="button" role="tab" aria-selected={cat === c} onClick={() => setCat(c)}>{c}</button>)}
                  </div>
                  <button type="button" className={t.chipsMore} aria-label="More categories" onClick={() => chipsRef.current?.scrollBy({ left: 260, behavior: 'smooth' })}><ChevronRight size={16} /></button>
                </div>

                <div className={t.controls} ref={gridRef}>
                  <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort templates">{SORTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                  <span className={t.count} aria-live="polite">{loading && !list.items.length ? 'Loading…' : `${list.total} template${list.total === 1 ? '' : 's'}`}</span>
                  <div className={t.viewToggle} role="group" aria-label="Layout">
                    <button type="button" aria-pressed={view === 'grid'} onClick={() => setView('grid')} aria-label="Grid view"><LayoutGrid size={15} /></button>
                    <button type="button" aria-pressed={view === 'list'} onClick={() => setView('list')} aria-label="List view"><List size={15} /></button>
                  </div>
                  <div className={t.filterWrap}>
                    <button type="button" className={t.filterBtn} aria-expanded={filterOpen} onClick={() => setFilterOpen((v) => !v)}><Filter size={14} /> Filter{filters ? ` · ${filters}` : ''}</button>
                    {filterOpen && (
                      <div className={t.filterPop} role="dialog" aria-label="Filter templates">
                        <FacetSelect label="Style" value={style} onChange={setStyle} counts={list.facets.style} />
                        <FacetSelect label="Framework" value={framework} onChange={setFramework} counts={list.facets.framework} />
                        <FacetSelect label="Works on" value={device} onChange={setDevice} counts={list.facets.device} />
                        <FacetSelect label="Price" value={tier} onChange={setTier} counts={{ free: list.facets.tier?.free || 0, premium: list.facets.tier?.premium || 0 }} labels={{ free: 'Free', premium: 'Premium' }} />
                        <button type="button" className={t.linkBtn} onClick={() => { setStyle(''); setFramework(''); setDevice(''); setTier(''); }} disabled={!filters}>Clear filters</button>
                      </div>
                    )}
                  </div>
                </div>

                {loading && !list.items.length ? (
                  <div aria-busy="true" aria-label="Loading templates"><DotGridCards count={8} /></div>
                ) : !list.items.length ? (
                  error ? <Empty icon={Sparkles} title="Templates couldn’t load" text="The API server didn’t answer. Start it and reload this page." />
                    : <Empty icon={Sparkles} title={tier === 'premium' ? 'No premium templates yet' : 'No template matches'} text={tier === 'premium' ? 'Every AakaarIO template is free for now.' : 'Try another search or category — or ask for the template you need.'} action={['Request a template', () => go('requests')]} />
                ) : (
                  <>
                    <div className={view === 'grid' ? t.grid : t.listView}>{list.items.map(card)}</div>
                    {list.page < list.pages && (
                      <button type="button" className={t.loadMore} onClick={loadMore} disabled={loading}>{loading ? 'Loading…' : `Load more · ${list.total - list.items.length} left`}</button>
                    )}
                  </>
                )}
              </>
            )}

            {section === 'categories' && (
              <Panel title="Categories" sub={`${TEMPLATE_CATEGORIES.length} categories · ${all.length} templates`}>
                <div className={t.catGrid}>
                  {TEMPLATE_CATEGORIES.map((c) => {
                    const items = all.filter((x) => x.category === c);
                    return (
                      <button key={c} type="button" className={t.catTile} disabled={!items.length} onClick={() => { setCat(c); setSection('explore'); }}>
                        {items[0] && <div className={t.catThumb}><Thumb template={toCard(items[0])} /></div>}
                        <b>{c}</b>
                        <small>{CATEGORY_HINT[c]} · {items.length ? `${items.length} template${items.length > 1 ? 's' : ''}` : 'coming soon'}</small>
                      </button>
                    );
                  })}
                </div>
              </Panel>
            )}

            {section === 'saved' && (
              <Panel title="Saved Templates" sub={favs !== null ? 'Saved to your account' : 'Saved in this browser — sign in to keep them on your account'}>
                {savedList.length ? <div className={t.grid}>{savedList.map(card)}</div> : <Empty icon={Heart} title="Nothing saved yet" text="Tap the ♥ on any template to keep it here." action={['Explore templates', () => go('explore')]} />}
              </Panel>
            )}

            {section === 'recent' && (
              <Panel title="Recently Viewed" sub={serverRecent.length ? 'Templates you previewed or used, newest first' : 'Templates you used in this browser, newest first'}>
                {recentList.length ? (
                  <ul className={t.recent}>
                    {recentList.map((x) => (
                      <li key={x.id}>
                        <div className={t.recentThumb}><Thumb template={x} /></div>
                        <div className={t.recentText}><b>{x.name}</b><small>{x._r.action === 'use' ? 'Used' : 'Viewed'} {timeAgo(new Date(x._r.at).getTime())}</small></div>
                        <button type="button" className={t.ghostSm} onClick={() => openPreview(x)}>Preview</button>
                        <button type="button" className={t.useBtn} onClick={() => start(x)}>Use <ArrowRight size={14} /></button>
                      </li>
                    ))}
                  </ul>
                ) : <Empty icon={Clock} title="Nothing viewed yet" text="Templates you preview or use show up here." action={['Explore templates', () => go('explore')]} />}
              </Panel>
            )}

            {section === 'mine' && <MyTemplates data={local} setData={setLocal} card={card} go={go} />}
            {section === 'customise' && (all.length
              ? <Customise key={custId || 'first'} initialId={custId} all={[...local.mine, ...all.map(toCard)]} use={start} setData={setLocal} go={go} />
              : <Empty icon={SlidersHorizontal} title="Loading templates…" text="Customise needs the catalog from the API server." />)}
            {section === 'import' && <ImportTemplates setData={setLocal} go={go} />}
            {section === 'requests' && <Requests data={local} setData={setLocal} />}
          </main>
        </div>
      </div>

      {preview && (
        <TemplatePreview x={preview} saved={saved.has(preview.id)} onSave={() => toggleSave(preview.id)} onClose={() => setPreview(null)}
          onUse={() => { setUsing({ tpl: preview, prompt: preview.prompt }); setPreview(null); }}
          onCustomise={() => { setCustId(preview.id); setPreview(null); setSection('customise'); }} />
      )}

      {using && (
        <UseTemplate tpl={using.tpl} prompt={using.prompt} onClose={() => setUsing(null)} onDone={() => {
          setLocal((d) => ({ ...d, recent: store.used(d.recent, using.tpl.id) }));
          router.push('/prompt-entry');
        }} />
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

function FacetSelect({ label, value, onChange, counts = {}, labels = {} }) {
  return (
    <label className={t.facet}>
      <b>{label}</b>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Any</option>
        {Object.entries(counts).map(([k, n]) => <option key={k} value={k} disabled={!n && value !== k}>{labels[k] || k} ({n})</option>)}
      </select>
    </label>
  );
}

// ── detail preview: pages, features, desktop / mobile ───────────────────────
function TemplatePreview({ x, saved, onSave, onClose, onUse, onCustomise }) {
  const fits = (d) => !x.responsive?.length || x.responsive.includes(d);
  const [device, setDevice] = useState(fits('desktop') ? 'desktop' : 'mobile');
  return (
    <div className={t.backdrop} onClick={onClose} role="presentation">
      <div className={t.modal} role="dialog" aria-modal="true" aria-label={`${x.name} preview`} onClick={(e) => e.stopPropagation()}>
        <button type="button" className={t.close} onClick={onClose} aria-label="Close"><X size={16} /></button>
        <div className={t.previewStage}>
          <div className={t.deviceTabs} role="tablist" aria-label="Preview size">
            {['desktop', 'mobile'].map((d) => {
              const I = DEVICE_ICON[d];
              return <button key={d} type="button" role="tab" aria-selected={device === d} onClick={() => setDevice(d)} disabled={!fits(d)}><I size={14} /> {d === 'desktop' ? 'Desktop' : 'Mobile'}</button>;
            })}
          </div>
          <div className={t.deviceFrameWrap}><div className={t.deviceFrame} data-device={device}><Thumb template={x} large /></div></div>
          <small className={t.dim}>Layout preview — Build generates the real app from this template.</small>
        </div>
        <div className={t.modalBody}>
          <span className={t.badge}>{x.category}</span>
          <h2>{x.name}</h2>
          <p>{x.desc}</p>
          <div className={t.metaChips}>
            {x.style && <span>{x.style}</span>}
            {(x.responsive || []).map((d) => <span key={d}>{d[0].toUpperCase() + d.slice(1)}</span>)}
            <span>{x.tier === 'premium' ? 'Premium' : 'Free'}</span>
            {x.license && <span title="Licence">{x.license}</span>}
            {x.version && <span title="Template version">v{x.version}</span>}
          </div>
          <div className={t.modalCols}>
            <div><b>Pages</b><ul>{(x.pages || []).map((p) => <li key={p}>{p}</li>)}</ul></div>
            <div><b>Includes</b><ul>{(x.features || []).map((f) => <li key={f}>{f}</li>)}</ul></div>
          </div>
          <div className={t.tags}>{(x.stack || []).map((s) => <span key={s}>{s}</span>)}</div>
          {x.prompt && <p className={t.modalNote}>“{x.prompt}”</p>}
          <div className={t.modalActions}>
            <button type="button" className={t.ghost} onClick={onSave} aria-pressed={saved}><Heart size={14} fill={saved ? 'currentColor' : 'none'} /> {saved ? 'Saved' : 'Save'}</button>
            <button type="button" className={t.ghost} onClick={onCustomise}><SlidersHorizontal size={14} /> Customise</button>
            <button type="button" className={t.primary} onClick={onUse}>Use Template <ArrowRight size={14} /></button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Use Template: where should it go? → a new Build project ─────────────────
function UseTemplate({ tpl, prompt, onClose, onDone }) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [current] = useState(() => (typeof window === 'undefined' ? null : loadProject()));
  const go = async () => {
    setBusy(true);
    const description = `${prompt}${name.trim() ? ` The app is called “${name.trim()}”.` : ''}`;
    setNavState('heroPrompt', { prompt: description, template: tpl.id });
    if (!tpl.origin) await catalog.track('template', tpl.id, 'use');
    onDone();
  };
  return (
    <div className={t.backdrop} onClick={onClose} role="presentation">
      <div className={`${t.modal} ${t.useModal}`} role="dialog" aria-modal="true" aria-label={`Use ${tpl.name}`} onClick={(e) => e.stopPropagation()}>
        <button type="button" className={t.close} onClick={onClose} aria-label="Close"><X size={16} /></button>
        <h2>Use “{tpl.name}”</h2>
        <p className={t.dim}>The template stays as it is — Build starts a new project from its description, then plans and generates the app.</p>
        <fieldset className={t.useTarget}>
          <legend>Where should it go?</legend>
          <label className={t.useOption}>
            <input type="radio" checked readOnly name="target" />
            <span><b>New project in Build</b><small>Starts fresh with this template’s pages and features.</small></span>
          </label>
        </fieldset>
        <label className={t.useName}><span>Project name (optional)</span><input value={name} onChange={(e) => setName(e.target.value)} placeholder={tpl.name} maxLength={60} /></label>
        {current?.prompt && (
          <p className={t.warn}>Build has “{current.plan?.name || current.prompt.slice(0, 48)}” open{current.code?.generated ? ' with generated code' : ''}. This template starts a new project in its place — download or deploy the current one first if you need it.</p>
        )}
        <div className={t.modalActions}>
          <button type="button" className={t.ghost} onClick={onClose}>Cancel</button>
          <button type="button" className={t.primary} onClick={go} disabled={busy}>{busy ? 'Opening Build…' : 'Create project'} <ArrowRight size={14} /></button>
        </div>
      </div>
    </div>
  );
}
