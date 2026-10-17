'use client';

// "Photos & logos" — search and import assets straight onto the canvas
// (icons have their own styled library: IconLibrary.jsx):
//
//   Photos  Openverse (https://openverse.org): openly licensed images; the
//           creator and licence show on hover and stay in the element title.
//   Logos   Iconify's brand sets (logos, simple-icons).
//   URL     Any image link.
//
// Both APIs are free and need no key. Imports land as normal `image`
// elements (src = the remote URL), so they move, resize and export like any
// other image. Results are fetched with an AbortController and a debounce so
// typing doesn't fire a request per keystroke.

import React, { useEffect, useState } from 'react';
import { Search, Loader2, Link2, AlertCircle } from 'lucide-react';
import { DRAG_MIME } from '../../../_lib/insert';
import { useEditorActions } from '../actions';
import { cx } from '../ui';
import { DotGridLines } from '@/components/common/DotGridSkeleton';

const ICONIFY = 'https://api.iconify.design';
const OPENVERSE = 'https://api.openverse.org/v1/images/';
const LOGO_SETS = 'logos,simple-icons,skill-icons,devicon';

const TABS = [
  { id: 'photos', label: 'Photos', placeholder: 'Search photos — e.g. office, coffee', fallback: 'workspace' },
  { id: 'logos', label: 'Logos', placeholder: 'Search brands — e.g. github, stripe', fallback: 'react' },
  { id: 'url', label: 'URL' },
];

const iconSrc = (id) => {
  const [prefix, name] = id.split(':');
  return `${ICONIFY}/${prefix}/${name}.svg`;
};

// An insertable image item, same shape as insert.js's imageItem plus a name.
const imageItem = (src, width, height, name, contain) => ({
  type: 'image',
  name,
  width: Math.round(width),
  height: Math.round(height),
  content: src,
  style: '',
  css: { objectFit: contain ? 'contain' : 'cover', ...(contain ? {} : { borderRadius: 12 }) },
});

// Debounced, abortable fetch of `url` (null = idle).
function useSearch(url) {
  const [state, setState] = useState({ loading: false, error: null, data: null });
  useEffect(() => {
    if (!url) return undefined;
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      setState((s) => ({ ...s, loading: true, error: null }));
      try {
        const res = await fetch(url, { signal: ctrl.signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        setState({ loading: false, error: null, data: await res.json() });
      } catch (err) {
        if (err.name !== 'AbortError') setState({ loading: false, error: 'Couldn’t reach the library — check your connection and try again.', data: null });
      }
    }, 350);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [url]);
  return state;
}

function ResultTile({ item, thumb, title, contain }) {
  const a = useEditorActions();
  return (
    <button
      type="button"
      draggable
      title={title}
      onDragStart={(e) => {
        e.dataTransfer.setData(DRAG_MIME, JSON.stringify(item));
        e.dataTransfer.effectAllowed = 'copy';
      }}
      onClick={() => a.insertAtCenter(item)}
      className="group relative flex items-center justify-center overflow-hidden rounded-lg border border-[var(--s-border)] bg-[var(--s-raised)] transition-[border-color,box-shadow] hover:border-[var(--s-accent)] hover:shadow-[0_0_0_3px_var(--s-active)]"
      style={{ aspectRatio: '1 / 1' }}
    >
      <img src={thumb} alt={title} loading="lazy" draggable={false} className={cx('pointer-events-none', contain ? 'w-3/5 h-3/5 object-contain' : 'w-full h-full object-cover')} />
    </button>
  );
}

function Status({ loading, error, empty, query }) {
  if (loading) return <div className="py-3"><DotGridLines lines={3} tone="light" label="Searching…" /></div>;
  if (error) return <p className="flex items-start gap-2 py-4 text-[12.5px] text-[#ef4444]"><AlertCircle size={14} className="mt-0.5 shrink-0" /> {error}</p>;
  if (empty) return <p className="py-6 text-[12.5px] text-center text-[var(--s-muted)]">No results for “{query}”.</p>;
  return null;
}

function UrlImport() {
  const a = useEditorActions();
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const valid = /^https?:\/\/\S+$/i.test(url.trim());

  // Load the image first to get its real proportions (and to fail early on
  // a link that isn't an image), then insert at up to 480px wide.
  const add = (e) => {
    e.preventDefault();
    if (!valid) return setError('Enter a full image link starting with http:// or https://');
    setBusy(true);
    setError(null);
    const src = url.trim();
    const img = new Image();
    img.onload = () => {
      const w = Math.min(480, img.naturalWidth || 480);
      const h = img.naturalWidth ? (w * img.naturalHeight) / img.naturalWidth : 320;
      a.insertAtCenter(imageItem(src, w, h, 'Web image'));
      setBusy(false);
      setUrl('');
    };
    img.onerror = () => {
      setBusy(false);
      setError('That link didn’t load as an image. Use a direct link to a .png, .jpg, .svg or .webp file.');
    };
    img.src = src;
  };

  return (
    <form onSubmit={add} className="space-y-2">
      <label className="flex items-center gap-2 h-10 px-3 rounded-lg border border-[var(--s-border)] bg-[var(--s-raised)] focus-within:border-[var(--s-accent)]">
        <Link2 size={15} className="text-[var(--s-faint)] shrink-0" />
        <input
          value={url}
          onChange={(e) => {
            setUrl(e.target.value);
            setError(null);
          }}
          placeholder="https://example.com/image.png"
          className="w-full text-[13px] bg-transparent outline-none text-[var(--s-text)] placeholder:text-[var(--s-faint)]"
        />
      </label>
      <button
        type="submit"
        disabled={!url.trim() || busy}
        className="inline-flex items-center justify-center w-full gap-1.5 h-9 rounded-lg text-[13px] font-semibold bg-[var(--s-accent)] text-white hover:brightness-105 disabled:opacity-40"
      >
        {busy ? <Loader2 size={14} className="animate-spin" /> : null} Import image
      </button>
      {error && <p className="text-[12px] text-[#ef4444]">{error}</p>}
      <p className="text-[11.5px] text-[var(--s-faint)]">Only import images you have the right to use.</p>
    </form>
  );
}

export function WebImport() {
  const [tab, setTab] = useState('photos');
  const [q, setQ] = useState('');

  const meta = TABS.find((t) => t.id === tab);
  const query = q.trim() || meta.fallback || '';
  const url =
    tab === 'logos'
      ? `${ICONIFY}/search?query=${encodeURIComponent(query)}&limit=48&prefixes=${LOGO_SETS}`
      : tab === 'photos'
        ? `${OPENVERSE}?q=${encodeURIComponent(query)}&page_size=24&mature=false`
        : null;
  const { loading, error, data } = useSearch(url);

  let results = null;
  if (tab === 'logos') {
    const icons = data?.icons || [];
    results = (
      <>
        <Status loading={loading && !icons.length} error={error} empty={!loading && !error && data && !icons.length} query={query} />
        <div className="grid grid-cols-5 gap-1.5">
          {icons.map((id) => (
            <ResultTile key={id} item={imageItem(iconSrc(id), 96, 96, id, true)} thumb={iconSrc(id)} title={id} contain />
          ))}
        </div>
      </>
    );
  } else if (tab === 'photos') {
    const photos = data?.results || [];
    results = (
      <>
        <Status loading={loading && !photos.length} error={error} empty={!loading && !error && data && !photos.length} query={query} />
        <div className="grid grid-cols-2 gap-1.5">
          {photos.map((p) => {
            const w = 480;
            const h = p.width && p.height ? Math.min(640, (w * p.height) / p.width) : 320;
            const credit = `${p.title || 'Untitled'} — ${p.creator || 'unknown'} · ${String(p.license || '').toUpperCase()} ${p.license_version || ''}`.trim();
            return <ResultTile key={p.id} item={imageItem(p.url, w, h, credit)} thumb={p.thumbnail || p.url} title={credit} />;
          })}
        </div>
        {photos.length > 0 && <p className="mt-2 text-[11px] text-[var(--s-faint)]">Openly licensed via Openverse — hover a photo for its creator and licence. Some licences require credit.</p>}
      </>
    );
  }

  return (
    <div className="space-y-3">
      <div role="tablist" className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[var(--s-raised)] border border-[var(--s-border)]">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={cx('h-7 rounded-md text-[12px] font-semibold transition-colors', tab === t.id ? 'bg-[var(--s-panel)] text-[var(--s-text)] shadow-sm' : 'text-[var(--s-muted)] hover:text-[var(--s-text)]')}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'url' ? (
        <UrlImport />
      ) : (
        <>
          <label className="flex items-center gap-2 h-9 px-3 rounded-lg border border-[var(--s-border)] bg-[var(--s-raised)] focus-within:border-[var(--s-accent)]">
            <Search size={14} className="text-[var(--s-faint)] shrink-0" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={meta.placeholder}
              className="w-full text-[13px] bg-transparent outline-none text-[var(--s-text)] placeholder:text-[var(--s-faint)]"
            />
          </label>
          {results}
        </>
      )}
    </div>
  );
}
