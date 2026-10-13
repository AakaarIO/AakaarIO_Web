'use client';

/**
 * Gallery — inspiration and discovery (Templates are reusable starting
 * points; the Gallery shows what can be built and lets you build from it).
 *
 *   hero + search · type chips · industry / style / sort / saved filters
 *   Featured creations · AI Creations (prompt → result) · Explore by industry
 *   · Recently added · Community showcase (your publications) · Publish
 *
 *   project detail: desktop / tablet / mobile preview, features, stack, live
 *   URL when there is one, Save, Share, Report, and “Use as Inspiration” —
 *   opens Build with this project as a reference plus what you'd change.
 *
 * Starter projects are SAMPLES by the AakaarIO team and say so. No likes,
 * views or “trending” numbers are shown — there's no engagement data to back
 * them. Saves, reports and your publications live in this browser until the
 * Gallery API (public listing + moderation) exists; the page says that too.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowRight, Bookmark, Check, ExternalLink, Flag, Laptop, Link2, Monitor, Plus, Search, Send, Smartphone, Sparkles, Tablet, Upload, Wand2, X,
} from 'lucide-react';
import { setNavState } from '@/lib/navState';
import { api as siteApi } from '@/lib/sitehost';
import ConsoleHeader from '../prompt-entry/_components/ConsoleHeader';
import ShellGlyphs from '../prompt-entry/_components/ShellGlyphs';
import pe from '../prompt-entry/prompt-entry.module.css';
import Thumb from '../templates/_components/Thumb';
import { INDUSTRIES, PROJECTS, STYLES, TYPES } from './_data';
import g from './gallery.module.css';

const KEYS = { saved: 'aakaario:gallery-saved', reported: 'aakaario:gallery-reported', mine: 'aakaario:gallery-mine' };
const DEVICES = [['desktop', 'Desktop', Monitor], ['tablet', 'Tablet', Tablet], ['mobile', 'Mobile', Smartphone]];
const SORTS = [['featured', 'Featured first'], ['newest', 'Newest'], ['name', 'Name A–Z']];
const INDUSTRY_PREVIEW = { 'E-commerce': 'store', Education: 'lms', Healthcare: 'health', Finance: 'finance', 'Real Estate': 'realestate', Productivity: 'dashboard', 'AI Tools': 'chat', Hospitality: 'restaurant', Community: 'community' };
const REASONS = ['Spam or misleading', 'Not the creator’s work', 'Inappropriate content', 'Broken or unsafe link'];

function load(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(KEYS[key]) || 'null') ?? fallback;
  } catch {
    return fallback;
  }
}
function keep(key, value) {
  try {
    localStorage.setItem(KEYS[key], JSON.stringify(value));
  } catch {
    /* storage blocked — kept for this visit */
  }
  return value;
}

export default function GalleryPage() {
  const router = useRouter();
  const shellRef = useRef(null);
  const gridRef = useRef(null);
  const [q, setQ] = useState('');
  const [type, setType] = useState('All');
  const [industry, setIndustry] = useState('');
  const [style, setStyle] = useState('');
  const [sort, setSort] = useState('featured');
  const [savedOnly, setSavedOnly] = useState(false);
  const [saved, setSaved] = useState([]);
  const [reported, setReported] = useState([]);
  const [mine, setMine] = useState([]);
  const [open, setOpen] = useState(null);
  const [publishing, setPublishing] = useState(false);
  const urlRead = useRef(false); // don't touch the URL until ?project= has been read

  useEffect(() => {
    const t = setTimeout(() => {
      setSaved(load('saved', []));
      setReported(load('reported', []));
      setMine(load('mine', []));
      const id = new URLSearchParams(window.location.search).get('project');
      urlRead.current = true;
      if (id) setOpen(id);
    }, 0);
    const onKey = (e) => {
      if (e.key === 'Escape') {
        setOpen(null);
        setPublishing(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      clearTimeout(t);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  // keep the open project in the URL, so it can be shared
  useEffect(() => {
    if (!urlRead.current) return;
    const url = open ? `/gallery?project=${encodeURIComponent(open)}` : '/gallery';
    window.history.replaceState(null, '', url);
  }, [open]);

  const all = useMemo(() => [...mine, ...PROJECTS].filter((p) => !reported.includes(p.id)), [mine, reported]);
  const byId = useMemo(() => Object.fromEntries([...mine, ...PROJECTS].map((p) => [p.id, p])), [mine]);
  const filtering = q.trim() || type !== 'All' || industry || style || savedOnly;
  const results = useMemo(() => {
    const needle = q.trim().toLowerCase();
    let out = all.filter((p) => (type === 'All' || p.type === type) && (!industry || p.industry === industry) && (!style || p.style === style)
      && (!savedOnly || saved.includes(p.id))
      && (!needle || `${p.name} ${p.desc} ${p.type} ${p.industry} ${p.style} ${(p.stack || []).join(' ')} ${(p.features || []).join(' ')}`.toLowerCase().includes(needle)));
    if (sort === 'newest') out = [...out].sort((a, b) => (b.added || '').localeCompare(a.added || ''));
    else if (sort === 'name') out = [...out].sort((a, b) => a.name.localeCompare(b.name));
    else out = [...out].sort((a, b) => Number(!!b.featured) - Number(!!a.featured) || (b.added || '').localeCompare(a.added || ''));
    return out;
  }, [all, q, type, industry, style, sort, savedOnly, saved]);

  const toggleSave = (id) => setSaved((s) => keep('saved', s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const inspire = (p, change) => {
    const prompt = `Build an app inspired by “${p.name}” — ${p.desc}${p.features?.length ? ` Key features: ${p.features.join('; ')}.` : ''}${change?.trim() ? ` Make it my own: ${change.trim()}` : ''}`;
    setNavState('heroPrompt', { prompt, inspiration: p.id });
    router.push('/prompt-entry');
  };
  const reset = () => {
    setQ('');
    setType('All');
    setIndustry('');
    setStyle('');
    setSavedOnly(false);
  };

  const card = (p, size = 'md') => (
    <article key={p.id} className={g.card} data-size={size}>
      <button type="button" className={g.cardShot} onClick={() => setOpen(p.id)} aria-label={`Preview ${p.name}`}>
        <Thumb template={p} large={size === 'lg'} />
        <span className={g.hoverHint}>Preview project</span>
      </button>
      <div className={g.cardMeta}>
        <div>
          <h3>{p.name}</h3>
          <small>{p.tagline || `${p.type} · ${p.industry}`}</small>
        </div>
        <button type="button" className={g.iconBtn} aria-pressed={saved.includes(p.id)} aria-label={saved.includes(p.id) ? `Remove ${p.name} from your collection` : `Save ${p.name}`} onClick={() => toggleSave(p.id)}>
          <Bookmark size={15} fill={saved.includes(p.id) ? 'currentColor' : 'none'} />
        </button>
      </div>
      <div className={g.cardFoot}>
        <span className={g.creator}>{p.sample ? <><i>Sample</i> {p.creator}</> : <><i data-mine="true">{p.visibility === 'public' ? 'In review' : p.visibility === 'unlisted' ? 'Unlisted' : 'Private'}</i> You</>}</span>
        {p.ai && <span className={g.aiTag}><Sparkles size={11} /> AI creation</span>}
      </div>
    </article>
  );

  const featured = all.filter((p) => p.featured);
  const aiCreations = all.filter((p) => p.ai).slice(0, 4);
  const recent = [...all].sort((a, b) => (b.added || '').localeCompare(a.added || '')).slice(0, 8);
  const current = open ? byId[open] : null;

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
            <h1>Discover what you can build</h1>
            <p>Featured projects, UI inspiration and AI creations made with AakaarIO. Preview anything — on desktop, tablet or mobile — and turn it into a starting point for your own app.</p>
            <form className={g.heroSearch} onSubmit={(e) => { e.preventDefault(); gridRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}>
              <Search size={16} aria-hidden="true" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search dashboards, stores, AI apps, healthcare…" aria-label="Search the gallery" />
              {q && <button type="button" className={g.clear} onClick={() => setQ('')} aria-label="Clear search"><X size={13} /></button>}
              <button type="submit" className={g.primary}>Explore <ArrowRight size={14} /></button>
            </form>
          </section>

          <div className={g.filters} ref={gridRef}>
            <div className={g.chips} role="tablist" aria-label="Project types">
              {TYPES.map((t) => <button key={t} type="button" role="tab" aria-selected={type === t} onClick={() => setType(t)}>{t}</button>)}
            </div>
            <div className={g.selects}>
              <select value={industry} onChange={(e) => setIndustry(e.target.value)} aria-label="Industry"><option value="">All industries</option>{INDUSTRIES.map((x) => <option key={x}>{x}</option>)}</select>
              <select value={style} onChange={(e) => setStyle(e.target.value)} aria-label="Style"><option value="">Any style</option>{STYLES.map((x) => <option key={x}>{x}</option>)}</select>
              <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort">{SORTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
              <button type="button" className={g.toggle} aria-pressed={savedOnly} onClick={() => setSavedOnly((v) => !v)}><Bookmark size={14} fill={savedOnly ? 'currentColor' : 'none'} /> Collection{saved.length ? ` · ${saved.length}` : ''}</button>
            </div>
          </div>

          {filtering ? (
            <section className={g.section}>
              <header className={g.sectionHead}>
                <div><h2>{results.length} result{results.length === 1 ? '' : 's'}</h2><p>{[type !== 'All' && type, industry, style, savedOnly && 'your collection', q.trim() && `“${q.trim()}”`].filter(Boolean).join(' · ')}</p></div>
                <button type="button" className={g.linkBtn} onClick={reset}>Clear all</button>
              </header>
              {results.length ? <div className={g.grid}>{results.map((p) => card(p))}</div> : (
                <div className={g.empty}>
                  <b>Nothing like that yet</b>
                  <p>Describe it instead — the builder can make it from a sentence.</p>
                  <button type="button" className={g.primary} onClick={() => { setNavState('heroPrompt', { prompt: q.trim() || 'A modern web app' }); router.push('/prompt-entry'); }}>Build “{q.trim() || 'it'}” <ArrowRight size={14} /></button>
                </div>
              )}
            </section>
          ) : (
            <>
              <section className={g.section}>
                <header className={g.sectionHead}><div><h2>Featured creations</h2><p>Hand-picked examples of what AakaarIO builds</p></div></header>
                <div className={g.featured}>{featured.map((p, i) => card(p, i < 2 ? 'lg' : 'md'))}</div>
              </section>

              <section className={g.section}>
                <header className={g.sectionHead}><div><h2><Wand2 size={18} /> AI Creations</h2><p>One sentence in, an app out — the original prompt next to the result</p></div></header>
                <div className={g.aiGrid}>
                  {aiCreations.map((p) => (
                    <article key={p.id} className={g.aiCard}>
                      <div className={g.prompt}><span>Prompt</span><p>“{p.prompt}”</p></div>
                      <div className={g.arrow} aria-hidden="true"><ArrowRight size={16} /></div>
                      <button type="button" className={g.aiResult} onClick={() => setOpen(p.id)} aria-label={`Preview ${p.name}`}>
                        <Thumb template={p} />
                        <b>{p.name}</b>
                      </button>
                    </article>
                  ))}
                </div>
              </section>

              <section className={g.section}>
                <header className={g.sectionHead}><div><h2>Explore by industry</h2><p>See what fits your field</p></div></header>
                <div className={g.industries}>
                  {INDUSTRIES.map((x) => {
                    const n = all.filter((p) => p.industry === x).length;
                    return (
                      <button key={x} type="button" className={g.industry} disabled={!n} onClick={() => { setIndustry(x); gridRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}>
                        <div className={g.industryShot}><Thumb template={{ preview: INDUSTRY_PREVIEW[x] || 'dashboard', tone: 'dark' }} /></div>
                        <b>{x}</b><small>{n ? `${n} project${n > 1 ? 's' : ''}` : 'coming soon'}</small>
                      </button>
                    );
                  })}
                </div>
              </section>

              <section className={g.section}>
                <header className={g.sectionHead}><div><h2>Recently added</h2><p>Newest first, by publication date</p></div></header>
                <div className={g.grid}>{recent.map((p) => card(p))}</div>
              </section>

              <section className={g.section}>
                <header className={g.sectionHead}>
                  <div><h2>Community showcase</h2><p>Projects published by AakaarIO builders</p></div>
                  <button type="button" className={g.primary} onClick={() => setPublishing(true)}><Upload size={14} /> Publish your project</button>
                </header>
                {mine.length ? <div className={g.grid}>{mine.filter((m) => !reported.includes(m.id)).map((p) => card(p))}</div> : (
                  <div className={g.empty}>
                    <b>Be the first to share</b>
                    <p>Publish an app you built with AakaarIO — pick one of your live Deployer.io apps or add a link.</p>
                    <button type="button" className={g.ghost} onClick={() => setPublishing(true)}><Plus size={14} /> Publish a project</button>
                  </div>
                )}
                <p className={g.note}>Community publishing is in early access: your publications are kept in this browser and shown only to you until public listing with review opens.</p>
              </section>
            </>
          )}

          <section className={g.cta}>
            <div><h2>Inspired by something?</h2><p>Open a project, preview it on any screen, then use it as a reference for your own app — or start from a reusable template.</p></div>
            <div className={g.ctaActions}>
              <button type="button" className={g.ghost} onClick={() => router.push('/templates')}>Browse templates</button>
              <button type="button" className={g.primary} onClick={() => router.push('/prompt-entry')}>Start building <ArrowRight size={14} /></button>
            </div>
          </section>
        </div>
      </div>

      {current && (
        <ProjectDetail key={current.id} p={current} saved={saved.includes(current.id)} onSave={() => toggleSave(current.id)} onClose={() => setOpen(null)} onInspire={inspire}
          onReport={(reason) => { setReported((r) => keep('reported', [...new Set([...r, current.id])])); setOpen(null); return reason; }}
          onUnpublish={current.sample ? null : () => { setMine((m) => keep('mine', m.filter((x) => x.id !== current.id))); setOpen(null); }} />
      )}
      {publishing && <Publish onClose={() => setPublishing(false)} onPublish={(p) => { setMine((m) => keep('mine', [p, ...m])); setPublishing(false); setOpen(p.id); }} />}
    </div>
  );
}

// ── project detail: responsive preview, facts, actions ──────────────────────
function ProjectDetail({ p, saved, onSave, onClose, onInspire, onReport, onUnpublish }) {
  const [device, setDevice] = useState(p.mobileFirst ? 'mobile' : 'desktop');
  const [change, setChange] = useState('');
  const [copied, setCopied] = useState(false);
  const [reporting, setReporting] = useState(false);
  const share = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/gallery?project=${encodeURIComponent(p.id)}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard blocked */
    }
  };
  return (
    <div className={g.backdrop} onClick={onClose} role="presentation">
      <div className={g.detail} role="dialog" aria-modal="true" aria-label={p.name} onClick={(e) => e.stopPropagation()}>
        <button type="button" className={g.close} onClick={onClose} aria-label="Close"><X size={16} /></button>
        <div className={g.stage}>
          <div className={g.devices} role="tablist" aria-label="Preview size">
            {DEVICES.map(([k, label, Icon]) => <button key={k} type="button" role="tab" aria-selected={device === k} onClick={() => setDevice(k)}><Icon size={14} /> {label}</button>)}
          </div>
          <div className={g.frameWrap}>
            <div className={g.frame} data-device={device}><Thumb template={p} large /></div>
          </div>
          <small className={g.stageNote}>{p.url ? 'Illustrative preview — open the live app for the real thing.' : 'Illustrative preview of the layout.'}</small>
        </div>
        <div className={g.info}>
          <div className={g.infoTags}>
            {p.sample ? <span className={g.sampleTag}>Sample</span> : <span className={g.sampleTag} data-mine="true">Yours · {p.visibility}</span>}
            {p.ai && <span className={g.aiTag}><Sparkles size={11} /> AI creation</span>}
          </div>
          <h2>{p.name}</h2>
          <p className={g.by}>by {p.sample ? p.creator : 'you'} · {p.type} · {p.industry}{p.style ? ` · ${p.style}` : ''}</p>
          <p>{p.desc}</p>
          {p.features?.length > 0 && <><b className={g.label}>Features</b><ul className={g.list}>{p.features.map((f) => <li key={f}><Check size={13} /> {f}</li>)}</ul></>}
          {p.stack?.length > 0 && <><b className={g.label}>Tech stack</b><div className={g.stack}>{p.stack.map((s) => <span key={s}>{s}</span>)}</div></>}
          {p.prompt && <><b className={g.label}>{p.ai ? 'Original prompt' : 'Described as'}</b><p className={g.quote}>“{p.prompt}”</p></>}
          {p.url && <a className={g.live} href={p.url} target="_blank" rel="noopener noreferrer"><Laptop size={14} /> Open live app <ExternalLink size={12} /></a>}
          <label className={g.change}>
            <span>Use it as inspiration — what would you change? (optional)</span>
            <textarea rows={2} value={change} onChange={(e) => setChange(e.target.value)} placeholder="e.g. for a dental clinic, in blue, with WhatsApp reminders" />
          </label>
          <div className={g.detailActions}>
            <button type="button" className={g.primary} onClick={() => onInspire(p, change)}><Wand2 size={14} /> Use as Inspiration</button>
            <button type="button" className={g.ghost} aria-pressed={saved} onClick={onSave}><Bookmark size={14} fill={saved ? 'currentColor' : 'none'} /> {saved ? 'Saved' : 'Save'}</button>
            <button type="button" className={g.ghost} onClick={share}>{copied ? <Check size={14} /> : <Link2 size={14} />} {copied ? 'Link copied' : 'Share'}</button>
            {onUnpublish ? (
              <button type="button" className={g.ghost} onClick={() => window.confirm('Remove this project from the gallery?') && onUnpublish()}><X size={14} /> Unpublish</button>
            ) : (
              <button type="button" className={g.ghost} onClick={() => setReporting((v) => !v)}><Flag size={14} /> Report</button>
            )}
          </div>
          {reporting && (
            <div className={g.report}>
              <b>Why are you reporting it?</b>
              {REASONS.map((r) => <button key={r} type="button" className={g.reason} onClick={() => onReport(r)}>{r}</button>)}
              <small>It’s hidden for you right away. Reports go to moderation once the Gallery review service is live.</small>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ── publish: from a live Deployer.io app or a link ──────────────────────────
function Publish({ onClose, onPublish }) {
  const [apps, setApps] = useState(null);
  const [form, setForm] = useState({ name: '', desc: '', type: 'Websites', industry: 'Productivity', style: 'Minimal', url: '', stack: '', visibility: 'unlisted', preview: 'dashboard', tone: 'dark' });
  const [err, setErr] = useState('');
  useEffect(() => {
    let off = false;
    siteApi.projects().then((r) => { if (!off) setApps((r.projects || []).filter((p) => p.live?.production)); }).catch(() => { if (!off) setApps([]); });
    return () => { off = true; };
  }, []);
  const submit = (e) => {
    e.preventDefault();
    const url = form.url.trim();
    if (form.name.trim().length < 2) return setErr('Give the project a name.');
    if (form.desc.trim().length < 10) return setErr('Describe it in a sentence.');
    if (url && !/^https?:\/\/[^\s]+$/i.test(url)) return setErr('The live link must start with https:// (or http:// for local apps).');
    onPublish({
      id: `mine-${Date.now().toString(36)}`, name: form.name.trim().slice(0, 60), desc: form.desc.trim().slice(0, 300), type: form.type, industry: form.industry, style: form.style,
      url: url || null, stack: form.stack.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 8), features: [], preview: form.preview, tone: form.tone,
      visibility: form.visibility, sample: false, added: new Date().toISOString().slice(0, 10), tagline: `${form.type} · ${form.industry}`,
    });
    return undefined;
  };
  return (
    <div className={g.backdrop} onClick={onClose} role="presentation">
      <form className={g.publish} role="dialog" aria-modal="true" aria-label="Publish your project" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <button type="button" className={g.close} onClick={onClose} aria-label="Close"><X size={16} /></button>
        <h2>Publish your project</h2>
        <p className={g.by}>Share something you built with AakaarIO.</p>
        {apps?.length > 0 && (
          <div className={g.apps}>
            <b className={g.label}>Your live apps</b>
            {apps.map((a) => (
              <button key={a.project_id} type="button" className={g.app} aria-pressed={form.url === a.live.production} onClick={() => setForm({ ...form, name: form.name || a.name, url: a.live.production })}>
                <b>{a.name}</b><small>{a.live.production.replace(/^https?:\/\//, '')}</small>
              </button>
            ))}
          </div>
        )}
        <div className={g.formGrid}>
          <label><span>Name</span><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="My booking app" /></label>
          <label><span>Live link (optional)</span><input value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} placeholder="https://…" /></label>
          <label className={g.wide}><span>Description</span><textarea rows={2} value={form.desc} onChange={(e) => setForm({ ...form, desc: e.target.value })} placeholder="What it does and who it's for" /></label>
          <label><span>Type</span><select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>{TYPES.filter((t) => t !== 'All').map((t) => <option key={t}>{t}</option>)}</select></label>
          <label><span>Industry</span><select value={form.industry} onChange={(e) => setForm({ ...form, industry: e.target.value })}>{INDUSTRIES.map((t) => <option key={t}>{t}</option>)}</select></label>
          <label><span>Style</span><select value={form.style} onChange={(e) => setForm({ ...form, style: e.target.value })}>{STYLES.map((t) => <option key={t}>{t}</option>)}</select></label>
          <label><span>Preview look</span>
            <select value={`${form.preview}:${form.tone}`} onChange={(e) => { const [preview, tone] = e.target.value.split(':'); setForm({ ...form, preview, tone }); }}>
              {[['dashboard:dark', 'Dashboard (dark)'], ['admin:light', 'Admin (light)'], ['store:light', 'Store'], ['crm:light', 'CRM board'], ['chat:dark', 'AI chat'], ['portfolio:light', 'Landing / portfolio'], ['health:light', 'Booking'], ['finance:dark', 'Finance'], ['community:light', 'Community']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
          <label className={g.wide}><span>Tech stack (comma separated)</span><input value={form.stack} onChange={(e) => setForm({ ...form, stack: e.target.value })} placeholder="Next.js, PostgreSQL" /></label>
          <fieldset className={g.wide}>
            <legend>Visibility</legend>
            {[['private', 'Private', 'Only you'], ['unlisted', 'Unlisted', 'Anyone with the link, once public sharing opens'], ['public', 'Public', 'Listed in the gallery after review']].map(([v, l, d]) => (
              <label key={v} className={g.radio}><input type="radio" name="vis" checked={form.visibility === v} onChange={() => setForm({ ...form, visibility: v })} /> <b>{l}</b> <small>{d}</small></label>
            ))}
          </fieldset>
        </div>
        {err && <p className={g.err}>{err}</p>}
        <p className={g.note}>Early access: publications are saved in this browser and visible only to you until public listing and review open. Only publish work you own.</p>
        <div className={g.detailActions}>
          <button type="button" className={g.ghost} onClick={onClose}>Cancel</button>
          <button type="submit" className={g.primary}><Send size={14} /> Publish</button>
        </div>
      </form>
    </div>
  );
}
