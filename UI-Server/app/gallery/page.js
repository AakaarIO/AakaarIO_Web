'use client';

/**
 * Gallery — reusable UI assets, separate from Templates (whole apps).
 *
 *   collections  All · iOS UI · Components · Funky · Visual assets ·
 *                Canvas sections · Showcase (sample projects, your publications)
 *   browse       search · categories · style / type / device / price filters ·
 *                recommended / newest / popular / name · grid or compact list ·
 *                favorites (on your account when signed in) · Load more
 *   detail       live preview on desktop / tablet / mobile · code · docs ·
 *                licence and version · only the actions the asset supports:
 *                Copy code, Add to project, Open in canvas, Download, Save
 *
 * Every asset is an original AakaarIO work (API-Server/app/catalog/assets);
 * code previews run in a sandboxed iframe. Popularity is real usage only.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle, ArrowRight, Check, Code2, Copy, Download, ExternalLink, FileText, Heart, LayoutGrid, Link2, List, Monitor, PenTool, PlusSquare,
  Search, Smartphone, Sparkles, Tablet, X,
} from 'lucide-react';
import { catalog } from '@/lib/catalog';
import { applyAdd, checkAdd } from '@/lib/addToProject';
import { setNavState } from '@/lib/navState';
import ConsoleHeader from '../prompt-entry/_components/ConsoleHeader';
import ShellGlyphs from '../prompt-entry/_components/ShellGlyphs';
import pe from '../prompt-entry/prompt-entry.module.css';
import { DotGridCards } from '@/components/common/DotGridSkeleton';
import AssetPreview from './_components/AssetPreview';
import Showcase from './_components/Showcase';
import g from './gallery.module.css';

const COLLECTIONS = [['', 'All'], ['ios', 'iOS UI'], ['components', 'Components'], ['funky', 'Funky'], ['visual', 'Visual assets'], ['canvas', 'Canvas sections'], ['showcase', 'Showcase']];
const FALLBACK_CATEGORIES = ['iOS UI', 'Components', 'Navigation', 'Dashboards', 'Cards', 'Forms', 'AI Interfaces', 'Animations', '3D', 'Funky', 'Illustrations', 'Icons', 'Device Mockups', 'Design Systems', 'Canvas Sections'];
const KINDS = [['component', 'Components'], ['screen', 'Screens'], ['section', 'Canvas sections'], ['visual', 'Visual assets']];
const KIND_LABEL = { component: 'Component', screen: 'Screen', section: 'Canvas section', visual: 'Visual asset' };
const SORTS = [['recommended', 'Recommended'], ['newest', 'Newest'], ['popular', 'Popular'], ['name', 'Name A–Z']];
const DEVICES = [['desktop', 'Desktop', Monitor], ['tablet', 'Tablet', Tablet], ['mobile', 'Mobile', Smartphone]];
const PAGE = 18;
const LOCAL_SAVES = 'aakaario:gallery-asset-saves';

const readLocal = () => {
  try {
    return JSON.parse(localStorage.getItem(LOCAL_SAVES) || '[]');
  } catch {
    return [];
  }
};
const writeLocal = (ids) => {
  try {
    localStorage.setItem(LOCAL_SAVES, JSON.stringify(ids));
  } catch {
    /* storage blocked — kept for this visit */
  }
  return ids;
};

export default function GalleryPage() {
  const router = useRouter();
  const shellRef = useRef(null);
  const gridRef = useRef(null);
  const [collection, setCollection] = useState('');
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  const [category, setCategory] = useState('');
  const [style, setStyle] = useState('');
  const [kind, setKind] = useState('');
  const [device, setDevice] = useState('');
  const [tier, setTier] = useState('');
  const [sort, setSort] = useState('recommended');
  const [view, setView] = useState('grid');
  const [savedOnly, setSavedOnly] = useState(false);
  const [categories, setCategories] = useState(FALLBACK_CATEGORIES);
  const [list, setList] = useState({ items: [], total: 0, page: 0, pages: 1, facets: {}, catalog_size: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [favs, setFavs] = useState(null); // on your account — null = this browser's
  const [localSaves, setLocalSaves] = useState([]);
  const [open, setOpen] = useState(null);
  const urlRead = useRef(false);

  const refreshFavs = useCallback(async () => {
    if (!catalog.signedIn()) return;
    try {
      const f = await catalog.favorites();
      setFavs(f.items.filter((x) => x.kind === 'asset').map((x) => x.id));
    } catch {
      setFavs(null);
    }
  }, []);

  useEffect(() => {
    const t0 = setTimeout(async () => {
      setLocalSaves(readLocal());
      const sp = new URLSearchParams(window.location.search);
      if (sp.get('c') === 'showcase' || sp.get('project')) setCollection('showcase');
      const id = sp.get('asset');
      urlRead.current = true;
      if (id) {
        try {
          setOpen(await catalog.asset(id));
        } catch (e) {
          setError(e);
        }
      }
      refreshFavs();
      try {
        setCategories((await catalog.facets()).asset_categories);
      } catch {
        /* the fallback list matches the server's */
      }
    }, 0);
    const onKey = (e) => e.key === 'Escape' && setOpen(null);
    window.addEventListener('keydown', onKey);
    return () => {
      clearTimeout(t0);
      window.removeEventListener('keydown', onKey);
    };
  }, [refreshFavs]);

  // the open asset is in the URL, so it can be shared
  useEffect(() => {
    if (!urlRead.current || collection === 'showcase') return;
    window.history.replaceState(null, '', open ? `/gallery?asset=${encodeURIComponent(open.id)}` : '/gallery');
  }, [open, collection]);

  useEffect(() => {
    const id = setTimeout(() => setDebounced(q.trim()), 250);
    return () => clearTimeout(id);
  }, [q]);

  const saved = useMemo(() => favs ?? localSaves, [favs, localSaves]);
  const params = useMemo(() => ({
    q: debounced, category, style, kind, device, tier, sort, page_size: PAGE, source: 1,
    collection: collection === 'canvas' ? '' : collection, ...(collection === 'canvas' ? { kind: 'section' } : {}),
    ...(savedOnly ? { ids: saved.join(',') || '-' } : {}),
  }), [debounced, category, style, kind, device, tier, sort, collection, savedOnly, saved]);

  useEffect(() => {
    if (collection === 'showcase') return undefined;
    const ctl = new AbortController();
    const t0 = setTimeout(async () => {
      setLoading(true);
      try {
        setList(await catalog.assets({ ...params, page: 1 }, ctl.signal));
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
  }, [params, collection]);

  const loadMore = async () => {
    setLoading(true);
    try {
      const r = await catalog.assets({ ...params, page: list.page + 1 });
      setList((l) => ({ ...r, items: [...l.items, ...r.items] }));
    } catch (e) {
      setError(e);
    } finally {
      setLoading(false);
    }
  };

  const toggleSave = async (id) => {
    if (favs !== null) {
      try {
        const r = saved.includes(id) ? await catalog.unsave('asset', id) : await catalog.save('asset', id);
        setFavs(r.items.filter((x) => x.kind === 'asset').map((x) => x.id));
      } catch (e) {
        setError(e);
      }
      return;
    }
    setLocalSaves((s) => writeLocal(s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  };
  const openAsset = (item) => {
    setOpen(item);
    catalog.track('asset', item.id, 'view');
  };
  const clear = () => {
    setQ('');
    setCategory('');
    setStyle('');
    setKind('');
    setDevice('');
    setTier('');
    setSavedOnly(false);
  };
  const filtering = !!(debounced || category || style || kind || device || tier || savedOnly);
  const facets = list.facets || {};

  const card = (x) => (
    <article key={x.id} className={g.card}>
      <button type="button" className={g.cardShot} onClick={() => openAsset(x)} aria-label={`Open ${x.name}`}>
        <AssetPreview item={x} />
        <span className={g.hoverHint}>Open</span>
      </button>
      <div className={g.cardMeta}>
        <div>
          <h3>{x.name}</h3>
          <small>{KIND_LABEL[x.asset_kind]} · {x.category}{x.style ? ` · ${x.style}` : ''}</small>
        </div>
        <button type="button" className={g.iconBtn} aria-pressed={saved.includes(x.id)} aria-label={saved.includes(x.id) ? `Remove ${x.name} from favorites` : `Save ${x.name} to favorites`} onClick={() => toggleSave(x.id)}>
          <Heart size={15} fill={saved.includes(x.id) ? 'currentColor' : 'none'} />
        </button>
      </div>
      <div className={g.cardFoot}>
        <span className={g.assetTags}>{(x.frameworks?.length ? x.frameworks : [x.source_lang === 'svg' ? 'SVG' : 'Canvas']).map((f) => <i key={f}>{f}</i>)}</span>
        <span className={g.tierTag} data-tier={x.tier}>{x.tier === 'premium' ? 'Premium' : 'Free'}{x.uses ? ` · ${x.uses}× used` : ''}</span>
      </div>
    </article>
  );

  const row = (x) => (
    <li key={x.id} className={g.compactRow}>
      <button type="button" className={g.compactMain} onClick={() => openAsset(x)}>
        <span className={g.kindDot} data-kind={x.asset_kind} aria-hidden="true">{x.asset_kind === 'section' ? <PenTool size={14} /> : x.asset_kind === 'visual' ? <Sparkles size={14} /> : <Code2 size={14} />}</span>
        <b>{x.name}</b>
        <small>{x.description}</small>
      </button>
      <span className={g.compactMeta}>{KIND_LABEL[x.asset_kind]} · {x.category}</span>
      <span className={g.tierTag} data-tier={x.tier}>{x.tier === 'premium' ? 'Premium' : 'Free'}</span>
      <button type="button" className={g.iconBtn} aria-pressed={saved.includes(x.id)} aria-label={saved.includes(x.id) ? `Remove ${x.name} from favorites` : `Save ${x.name} to favorites`} onClick={() => toggleSave(x.id)}>
        <Heart size={15} fill={saved.includes(x.id) ? 'currentColor' : 'none'} />
      </button>
    </li>
  );

  return (
    <div className={`${pe.root} ${g.page}`}>
      <ConsoleHeader />
      <div ref={shellRef} className={g.shell}>
        <div className={pe.glow} aria-hidden="true" />
        <div className={pe.grid} aria-hidden="true" />
        <ShellGlyphs rootRef={shellRef} />
        <div className={g.wrap}>
          <section className={g.hero}>
            <span className={g.badge}>Gallery</span>
            <h1>Components, screens &amp; visual assets</h1>
            <p>iOS-inspired UI, production-ready components, experimental designs and visual assets — preview them live, copy the code, add them to your project or drop them onto the canvas.</p>
            <form className={g.heroSearch} onSubmit={(e) => { e.preventDefault(); gridRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}>
              <Search size={16} aria-hidden="true" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={collection === 'showcase' ? 'Search projects…' : 'Search tab bars, pricing, glass, charts, 3D…'} aria-label="Search the gallery" />
              {q && <button type="button" className={g.clear} onClick={() => setQ('')} aria-label="Clear search"><X size={13} /></button>}
              <button type="submit" className={g.primary}>Search <ArrowRight size={14} /></button>
            </form>
          </section>

          <div className={g.collections} role="tablist" aria-label="Collections">
            {COLLECTIONS.map(([id, label]) => (
              <button key={id || 'all'} type="button" role="tab" aria-selected={collection === id} onClick={() => { setCollection(id); setOpen(null); if (id !== 'showcase') window.history.replaceState(null, '', '/gallery'); }}>{label}</button>
            ))}
          </div>

          {collection === 'showcase' ? <Showcase q={q} setQ={setQ} /> : (
            <>
              <div className={g.filters} ref={gridRef}>
                <div className={g.chips} role="tablist" aria-label="Categories">
                  <button type="button" role="tab" aria-selected={!category} onClick={() => setCategory('')}>All</button>
                  {categories.map((c) => (
                    <button key={c} type="button" role="tab" aria-selected={category === c} onClick={() => setCategory(c)} disabled={facets.category && !facets.category[c] && category !== c}>
                      {c}{facets.category?.[c] ? <small> {facets.category[c]}</small> : null}
                    </button>
                  ))}
                </div>
                <div className={g.selects}>
                  <select value={style} onChange={(e) => setStyle(e.target.value)} aria-label="Style"><option value="">Any style</option>{Object.entries(facets.style || {}).map(([k, n]) => <option key={k} value={k}>{k} ({n})</option>)}</select>
                  {collection !== 'canvas' && <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Asset type"><option value="">Any type</option>{KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>}
                  <select value={device} onChange={(e) => setDevice(e.target.value)} aria-label="Device"><option value="">Any device</option>{Object.entries(facets.device || {}).map(([k, n]) => <option key={k} value={k}>{k} ({n})</option>)}</select>
                  <select value={tier} onChange={(e) => setTier(e.target.value)} aria-label="Price"><option value="">Free &amp; premium</option><option value="free">Free ({facets.tier?.free || 0})</option><option value="premium">Premium ({facets.tier?.premium || 0})</option></select>
                  <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort">{SORTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                  <button type="button" className={g.toggle} aria-pressed={savedOnly} onClick={() => setSavedOnly((v) => !v)}><Heart size={14} fill={savedOnly ? 'currentColor' : 'none'} /> Favorites{saved.length ? ` · ${saved.length}` : ''}</button>
                  <div className={g.viewToggle} role="group" aria-label="Layout">
                    <button type="button" aria-pressed={view === 'grid'} onClick={() => setView('grid')} aria-label="Grid view"><LayoutGrid size={15} /></button>
                    <button type="button" aria-pressed={view === 'list'} onClick={() => setView('list')} aria-label="Compact list"><List size={15} /></button>
                  </div>
                </div>
              </div>

              {error && (
                <div className={g.errorBox} role="alert">
                  <AlertTriangle size={15} /> <span>{error.message}</span>
                  {error.code === 'SIGNED_OUT' && <button type="button" className={g.linkBtn} onClick={() => router.push('/login?next=/gallery')}>Sign in</button>}
                  <button type="button" className={g.linkBtn} onClick={() => setError(null)}>Dismiss</button>
                </div>
              )}

              <section className={g.section}>
                <header className={g.sectionHead}>
                  <div>
                    <h2 aria-live="polite">{loading && !list.items.length ? 'Loading…' : `${list.total} asset${list.total === 1 ? '' : 's'}`}</h2>
                    <p>{filtering ? [category, style, kind && KIND_LABEL[kind], device, tier, savedOnly && 'favorites', debounced && `“${debounced}”`].filter(Boolean).join(' · ') : `${list.catalog_size || '—'} original assets · previews run in a sandbox`}</p>
                  </div>
                  {filtering && <button type="button" className={g.linkBtn} onClick={clear}>Clear all</button>}
                </header>
                {loading && !list.items.length ? (
                  <div aria-busy="true" aria-label="Loading assets"><DotGridCards count={6} /></div>
                ) : !list.items.length ? (
                  <div className={g.empty}>
                    <b>{error ? 'The gallery couldn’t load' : savedOnly ? 'No favorites yet' : tier === 'premium' ? 'No premium assets yet' : 'Nothing matches'}</b>
                    <p>{error ? 'The API server didn’t answer — start it and reload.' : savedOnly ? 'Tap ♥ on any asset to keep it here.' : tier === 'premium' ? 'Every Gallery asset is free for now.' : 'Try another search or category.'}</p>
                    {filtering && <button type="button" className={g.ghost} onClick={clear}>Clear filters</button>}
                  </div>
                ) : view === 'grid' ? (
                  <div className={g.grid}>{list.items.map(card)}</div>
                ) : (
                  <ul className={g.compact}>{list.items.map(row)}</ul>
                )}
                {list.items.length > 0 && list.page < list.pages && (
                  <button type="button" className={g.loadMore} onClick={loadMore} disabled={loading}>{loading ? 'Loading…' : `Load more · ${list.total - list.items.length} left`}</button>
                )}
              </section>

              <section className={g.cta}>
                <div><h2>Need a whole app?</h2><p>Templates are complete starting points — pages, data and flows. The Gallery is for the pieces.</p></div>
                <div className={g.ctaActions}>
                  <button type="button" className={g.ghost} onClick={() => router.push('/templates')}>Browse templates</button>
                  <button type="button" className={g.primary} onClick={() => router.push('/prompt-entry')}>Start building <ArrowRight size={14} /></button>
                </div>
              </section>
            </>
          )}
        </div>
      </div>

      {open && collection !== 'showcase' && (
        <AssetDetail key={open.id} item={open} saved={saved.includes(open.id)} onSave={() => toggleSave(open.id)} onClose={() => setOpen(null)} router={router} />
      )}
    </div>
  );
}

// ── detail: live preview, code, docs, actions ───────────────────────────────
function AssetDetail({ item, saved, onSave, onClose, router }) {
  const devices = DEVICES.filter(([k]) => !item.devices?.length || item.devices.includes(k));
  const [device, setDevice] = useState(devices.find(([k]) => k === 'desktop')?.[0] || devices[0]?.[0] || 'desktop');
  const [tab, setTab] = useState('preview');
  const [flash, setFlash] = useState('');
  const [adding, setAdding] = useState(false);
  const can = (a) => item.actions?.includes(a);
  const say = (m) => {
    setFlash(m);
    setTimeout(() => setFlash(''), 1800);
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(item.source);
      catalog.track('asset', item.id, 'copy');
      say('Code copied');
    } catch {
      say('Clipboard blocked — select the code in the Code tab');
      setTab('code');
    }
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([item.source], { type: 'image/svg+xml' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${item.id}.svg`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const toCanvas = async () => {
    setNavState('canvasInsert', { key: item.canvas_key, name: item.name });
    await catalog.track('asset', item.id, 'canvas');
    router.push('/editor');
  };
  const share = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/gallery?asset=${encodeURIComponent(item.id)}`);
      say('Link copied');
    } catch {
      /* clipboard blocked */
    }
  };
  return (
    <div className={g.backdrop} onClick={onClose} role="presentation">
      <div className={g.detail} role="dialog" aria-modal="true" aria-label={item.name} onClick={(e) => e.stopPropagation()}>
        <button type="button" className={g.close} onClick={onClose} aria-label="Close"><X size={16} /></button>
        <div className={g.stage}>
          <div className={g.stageBar}>
            <div className={g.devices} role="tablist" aria-label="View">
              <button type="button" role="tab" aria-selected={tab === 'preview'} onClick={() => setTab('preview')}><Monitor size={14} /> Preview</button>
              {item.source && <button type="button" role="tab" aria-selected={tab === 'code'} onClick={() => setTab('code')}><Code2 size={14} /> Code</button>}
              {item.docs && <button type="button" role="tab" aria-selected={tab === 'docs'} onClick={() => setTab('docs')}><FileText size={14} /> Docs</button>}
            </div>
            {tab === 'preview' && item.asset_kind !== 'section' && item.source_lang !== 'svg' && devices.length > 1 && (
              <div className={g.devices} role="tablist" aria-label="Preview size">
                {devices.map(([k, label, Icon]) => <button key={k} type="button" role="tab" aria-selected={device === k} onClick={() => setDevice(k)}><Icon size={14} /> {label}</button>)}
              </div>
            )}
          </div>
          {tab === 'preview' && (
            <div className={g.frameWrap}>
              <div className={g.assetFrame} data-device={item.asset_kind === 'section' || item.source_lang === 'svg' ? 'desktop' : device}><AssetPreview item={item} device={device} eager /></div>
            </div>
          )}
          {tab === 'code' && <pre className={g.codeBox} tabIndex={0} aria-label={`${item.name} source code`}><code>{item.source}</code></pre>}
          {tab === 'docs' && <div className={g.docsBox}><p>{item.docs}</p>{item.file_name && <p><b>Suggested path:</b> <code>{item.file_name}</code></p>}</div>}
          <small className={g.stageNote}>{item.asset_kind === 'section' ? 'Drawn from the canvas section itself — fully editable once inserted.' : item.source_lang === 'svg' ? 'Original SVG artwork.' : 'Live code, running in a sandboxed frame.'}</small>
        </div>
        <div className={g.info}>
          <div className={g.infoTags}>
            <span className={g.sampleTag}>{KIND_LABEL[item.asset_kind]}</span>
            <span className={g.tierTag} data-tier={item.tier}>{item.tier === 'premium' ? 'Premium' : 'Free'}</span>
          </div>
          <h2>{item.name}</h2>
          <p className={g.by}>{item.category}{item.style ? ` · ${item.style}` : ''} · v{item.version}</p>
          <p>{item.description}</p>
          <dl className={g.facts}>
            {item.frameworks?.length > 0 && <><dt>Works with</dt><dd>{item.frameworks.join(', ')}</dd></>}
            <dt>Dependencies</dt><dd>{item.dependencies?.length ? item.dependencies.join(', ') : 'None'}</dd>
            {item.devices?.length > 0 && <><dt>Devices</dt><dd>{item.devices.join(', ')}</dd></>}
            <dt>Licence</dt><dd>{item.license}{item.attribution ? ` — ${item.attribution}` : ''}</dd>
            {item.uses > 0 && <><dt>Used</dt><dd>{item.uses}× on AakaarIO</dd></>}
          </dl>
          {item.tags?.length > 0 && <div className={g.stack}>{item.tags.map((s) => <span key={s}>{s}</span>)}</div>}

          <div className={g.detailActions}>
            {can('copy') && <button type="button" className={g.primary} onClick={copy}><Copy size={14} /> Copy code</button>}
            {can('add') && <button type="button" className={g.ghost} aria-expanded={adding} onClick={() => setAdding((v) => !v)}><PlusSquare size={14} /> Add to project</button>}
            {can('canvas') && <button type="button" className={g.primary} onClick={toCanvas}><PenTool size={14} /> Open in canvas</button>}
            {can('download') && <button type="button" className={g.ghost} onClick={download}><Download size={14} /> Download SVG</button>}
            <button type="button" className={g.ghost} aria-pressed={saved} onClick={onSave}><Heart size={14} fill={saved ? 'currentColor' : 'none'} /> {saved ? 'Saved' : 'Save'}</button>
            <button type="button" className={g.ghost} onClick={share}><Link2 size={14} /> Share</button>
          </div>
          {flash && <p className={g.flash} role="status"><Check size={13} /> {flash}</p>}
          {adding && <AddToProject item={item} router={router} />}
        </div>
      </div>
    </div>
  );
}

// ── Add to project: compatibility, dependencies, conflicts, then confirm ────
function AddToProject({ item, router }) {
  const [check] = useState(() => checkAdd(item));
  const [mode, setMode] = useState(check.conflict ? 'rename' : 'add');
  const [addDeps, setAddDeps] = useState(true);
  const [done, setDone] = useState(null);
  if (!check.ok) {
    return (
      <div className={g.addBox} data-state="error" role="alert">
        <b><AlertTriangle size={14} /> Can’t add it yet</b>
        <p>{check.message}</p>
        {check.reason === 'NO_CODE' && <button type="button" className={g.ghost} onClick={() => router.push('/prompt-entry')}>Start a project <ArrowRight size={14} /></button>}
      </div>
    );
  }
  if (done) {
    return (
      <div className={g.addBox} data-state="ok" role="status">
        <b><Check size={14} /> Added to {check.project}</b>
        <p>{done.replaced ? 'Replaced' : 'Created'} <code>{done.path}</code>{done.addedDeps.length ? ` and added ${done.addedDeps.join(', ')} to package.json` : ''}. Nothing else was changed.</p>
        <button type="button" className={g.primary} onClick={() => router.push('/code')}>Open in Code <ExternalLink size={13} /></button>
      </div>
    );
  }
  const confirm = () => {
    if (mode === 'replace' && !window.confirm(`Replace ${check.path} in ${check.project}? Your current version of that file will be overwritten.`)) return;
    const r = applyAdd(item, { mode, addDeps });
    if (r.ok) catalog.track('asset', item.id, 'add');
    setDone(r.ok ? r : null);
  };
  return (
    <div className={g.addBox}>
      <b>Add to “{check.project}”</b>
      <ul className={g.checks}>
        <li data-ok="true"><Check size={13} /> React project — compatible</li>
        <li data-ok={!check.conflict}>{check.conflict ? <AlertTriangle size={13} /> : <Check size={13} />} {check.conflict ? (check.samePath ? `${check.path} already has this exact component` : `${check.path} already exists`) : `New file: ${check.path}`}</li>
        <li data-ok={!check.missing.length}>{check.missing.length ? <AlertTriangle size={13} /> : <Check size={13} />} {check.missing.length ? `Not in package.json: ${check.missing.join(', ')}` : 'All dependencies are already installed'}</li>
      </ul>
      {check.conflict && (
        <fieldset className={g.addChoice}>
          <legend>The file exists — what should happen?</legend>
          <label><input type="radio" name="mode" checked={mode === 'rename'} onChange={() => setMode('rename')} /> Keep it, add this as <code>{check.altPath}</code></label>
          <label><input type="radio" name="mode" checked={mode === 'replace'} onChange={() => setMode('replace')} /> Replace that file</label>
        </fieldset>
      )}
      {check.missing.length > 0 && <label className={g.addChoice}><input type="checkbox" checked={addDeps} onChange={(e) => setAddDeps(e.target.checked)} /> Add {check.missing.join(', ')} to package.json</label>}
      <button type="button" className={g.primary} onClick={confirm} disabled={check.samePath && mode === 'replace'}>Add to project <ArrowRight size={14} /></button>
    </div>
  );
}
