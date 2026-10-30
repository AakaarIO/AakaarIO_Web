'use client';

// Icons — a styled, searchable icon library for the Elements panel, backed
// by Iconify (https://iconify.design; free, no key, open-source sets).
//
//  • Style: Line · Solid · Duotone (Phosphor — one consistent family in
//    three weights) · Colour (Fluent Color, Streamline Color) · 3D (Fluent
//    Emoji) · Emoji (Noto) · Animated (Line MD, SVG Spinners — they animate
//    on the canvas and in exports, being animated SVGs).
//  • Browse by category, or search (the panel's search box searches here too).
//  • Badge: insert the bare icon, or inside a soft / solid / outline / glass
//    badge — tiles preview the choice live. Colour and size are applied on
//    insert; the badge is a normal container + image, fully editable.
//  • Recently used icons come back first. Click to insert, or drag onto the
//    canvas.
//
// Search runs locally over each set's full icon list (fetched once from
// Iconify's /collection endpoint and cached), because Iconify's public
// search doesn't index the emoji sets and barely matches the colour ones.
// Topics and common words expand to synonyms ("coffee" → hot-beverage, cup…).

import React, { useEffect, useMemo, useState } from 'react';
import { Search, Loader2, AlertCircle, Clock3, X } from 'lucide-react';
import { DRAG_MIME } from '../../../_lib/insert';
import { useEditorActions } from '../actions';
import { cx } from '../ui';

const API = 'https://api.iconify.design';
const RECENT_KEY = 'aakaario:icons:recent';
const PAGE = 40;

// Phosphor names (verified) for the Essentials view of Line / Solid / Duotone.
const ESSENTIALS = 'house magnifying-glass user gear heart star bell envelope calendar camera shopping-cart check-circle x-circle plus-circle arrow-right download upload share-network lock globe phone chat-circle image play-circle chart-bar chart-line-up rocket lightning shield-check credit-card map-pin clock folder file-text cloud code users trophy gift sparkle'.split(' ');
// Emoji names shared by Fluent Emoji and Noto (verified).
const EMOJI_ESSENTIALS = 'rocket fire sparkles light-bulb trophy gem-stone party-popper glowing-star red-heart thumbs-up money-bag chart-increasing laptop mobile-phone globe-showing-americas camera wrapped-gift crown high-voltage artist-palette hundred-points check-mark-button bell locked shopping-cart package envelope calendar alarm-clock magnifying-glass-tilted-left gear bar-chart handshake waving-hand smiling-face-with-sunglasses star-struck books graduation-cap house'.split(' ');

// Animated starters (verified) — so the default view needs no list download.
const ANIMATED_ESSENTIALS = 'line-md:loading-loop line-md:loading-twotone-loop line-md:uploading-loop line-md:downloading-loop line-md:confirm-circle line-md:check-list-3-twotone line-md:heart-twotone line-md:star-alt-twotone line-md:bell-twotone-loop line-md:email-twotone line-md:home-twotone line-md:account line-md:search-twotone line-md:cog-loop line-md:sunny-outline-loop line-md:moon-twotone-loop line-md:cloud-up-twotone line-md:lightbulb-twotone line-md:chat-round-dots-twotone line-md:calendar line-md:image-twotone line-md:play-filled line-md:menu line-md:arrow-right line-md:plus-circle-twotone line-md:close-circle-twotone line-md:alert-circle-twotone line-md:clipboard-check-twotone line-md:github-loop line-md:heart-filled line-md:thumbs-up-twotone line-md:coffee-loop line-md:sun-rising-loop line-md:emoji-smile-twotone svg-spinners:3-dots-bounce svg-spinners:90-ring-with-bg svg-spinners:bars-rotate-fade svg-spinners:pulse-rings-multiple svg-spinners:blocks-shuffle-3 svg-spinners:wind-toy svg-spinners:6-dots-scale'.split(' ');

// mono: takes a colour · sources: [prefix, keep(name)] the style draws from
// · browse: the default view (no search), else the first icons of the sources.
const PH_WEIGHTS = /-(thin|light|bold|fill|duotone)$/;
const STYLES = [
  { id: 'line', label: 'Line', mono: true, sample: 'ph:star', browse: () => ESSENTIALS.map((n) => `ph:${n}`), sources: [['ph', (n) => !PH_WEIGHTS.test(n)]] },
  { id: 'solid', label: 'Solid', mono: true, sample: 'ph:star-fill', browse: () => ESSENTIALS.map((n) => `ph:${n}-fill`), sources: [['ph', (n) => n.endsWith('-fill')]] },
  { id: 'duotone', label: 'Duotone', mono: true, sample: 'ph:star-duotone', browse: () => ESSENTIALS.map((n) => `ph:${n}-duotone`), sources: [['ph', (n) => n.endsWith('-duotone')]] },
  { id: 'colour', label: 'Colour', sample: 'fluent-color:star-24', sources: [['fluent-color', (n) => n.endsWith('-24')], ['streamline-color', (n) => !n.endsWith('-flat')], ['flat-color-icons', () => true]] },
  { id: '3d', label: '3D', sample: 'fluent-emoji:glowing-star', browse: () => EMOJI_ESSENTIALS.map((n) => `fluent-emoji:${n}`), sources: [['fluent-emoji', () => true]] },
  { id: 'emoji', label: 'Emoji', sample: 'noto:glowing-star', browse: () => EMOJI_ESSENTIALS.map((n) => `noto:${n}`), sources: [['noto', () => true]] },
  { id: 'animated', label: 'Animated', mono: true, sample: 'line-md:star-alt-twotone', browse: () => ANIMATED_ESSENTIALS, sources: [['line-md', () => true], ['svg-spinners', () => true]] },
];

// Browse by topic: each chip is a search.
const TOPICS = {
  Essentials: null,
  Arrows: ['arrow', 'caret', 'chevron'],
  Business: ['briefcase', 'building', 'presentation', 'handshake', 'office', 'target', 'trophy', 'chart'],
  Chat: ['chat', 'message', 'envelope', 'mail', 'phone', 'bell', 'megaphone', 'comment'],
  Media: ['play', 'pause', 'music', 'video', 'camera', 'image', 'microphone', 'film', 'headphone', 'speaker'],
  Shopping: ['cart', 'bag', 'basket', 'store', 'tag', 'gift', 'package', 'receipt'],
  Money: ['money', 'coin', 'currency', 'wallet', 'credit-card', 'bank', 'piggy', 'dollar', 'cash', 'banknote'],
  Weather: ['sun', 'cloud', 'rain', 'snow', 'wind', 'thermometer', 'umbrella', 'moon', 'lightning', 'storm'],
  Devices: ['laptop', 'desktop', 'device', 'monitor', 'keyboard', 'mouse', 'watch', 'tablet', 'computer', 'mobile'],
  Files: ['file', 'folder', 'document', 'clipboard', 'paperclip', 'archive', 'note'],
  People: ['user', 'people', 'person', 'account', 'smile', 'face', 'hand'],
  Charts: ['chart', 'graph', 'trend', 'pie', 'analytics'],
  Security: ['lock', 'shield', 'key', 'fingerprint', 'password', 'eye'],
  Travel: ['airplane', 'car', 'map', 'globe', 'train', 'bus', 'compass', 'suitcase', 'bicycle', 'ship'],
  Food: ['coffee', 'beverage', 'pizza', 'hamburger', 'wine', 'beer', 'cake', 'cookie', 'fork', 'bowl', 'apple'],
  Nature: ['tree', 'leaf', 'flower', 'plant', 'mountain', 'fire', 'water', 'paw', 'bug'],
};
// Common words → the names icon sets actually use.
const SYNONYMS = {
  home: ['home', 'house'], search: ['search', 'magnifying'], settings: ['settings', 'gear', 'cog'], user: ['user', 'person', 'account'],
  mail: ['mail', 'envelope'], email: ['mail', 'envelope'], heart: ['heart', 'love'], love: ['heart', 'love'], delete: ['trash', 'delete', 'bin'],
  check: ['check', 'tick'], money: TOPICS.Money, coffee: ['coffee', 'beverage', 'teacup', 'cup'], chart: TOPICS.Charts, phone: ['phone', 'mobile', 'call'],
  star: ['star', 'sparkle'], ai: ['sparkle', 'robot', 'magic', 'brain'], idea: ['bulb', 'lightbulb'], time: ['clock', 'time', 'timer', 'alarm'],
};

const SWATCHES = [
  { c: '#111113', label: 'Ink' },
  { c: 'brand', label: 'Brand' },
  { c: '#64748b', label: 'Slate' },
  { c: '#2563eb', label: 'Blue' },
  { c: '#7c3aed', label: 'Violet' },
  { c: '#16a34a', label: 'Green' },
  { c: '#e11d48', label: 'Rose' },
  { c: '#ffffff', label: 'White' },
];

const BADGES = [
  { id: 'plain', label: 'Plain' },
  { id: 'soft', label: 'Soft' },
  { id: 'solid', label: 'Solid' },
  { id: 'outline', label: 'Outline' },
  { id: 'glass', label: 'Glass' },
];
const SIZES = [
  { id: 's', label: 'S', px: 40 },
  { id: 'm', label: 'M', px: 64 },
  { id: 'l', label: 'L', px: 96 },
];

const brandHex = () => {
  if (typeof window === 'undefined') return '#ff6b00';
  const v = getComputedStyle(document.documentElement).getPropertyValue('--c-main').trim();
  return /^#[0-9a-f]{6}$/i.test(v) ? v : '#ff6b00';
};
const svgUrl = (id, color) => {
  const [prefix, name] = id.split(':');
  return `${API}/${prefix}/${name}.svg${color ? `?color=${encodeURIComponent(color)}` : ''}`;
};
const pretty = (id) => id.split(':')[1].replace(/-(24|fill|duotone)$/, '').replace(/-/g, ' ');
const shade = (hex, f) => `#${[1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * f).toString(16).padStart(2, '0')).join('')}`;

// Badge look for a colour, as inline CSS — used for both the tile preview
// and the inserted container, so what you see is what you get.
function badgeCss(badge, color) {
  switch (badge) {
    case 'soft':
      return { background: `${color}1f`, borderRadius: '28%' };
    case 'solid':
      return { background: color, borderRadius: 999 };
    case 'outline':
      return { background: 'transparent', borderWidth: 1.5, borderStyle: 'solid', borderColor: `${color}66`, borderRadius: '28%' };
    case 'glass':
      return { background: `linear-gradient(135deg, ${color}, ${shade(color, 0.62)})`, borderRadius: '30%', boxShadow: `0 8px 20px -6px ${color}99, inset 0 1px 0 rgba(255,255,255,0.35)` };
    default:
      return null;
  }
}
// On solid / glass badges a one-colour icon turns white.
const iconColorFor = (style, badge, color) => (!style.mono ? null : badge === 'solid' || badge === 'glass' ? '#ffffff' : color);

// The insertable item: a bare image, or a badge container with the icon centred.
function makeItem(id, style, badge, color, px) {
  const src = svgUrl(id, iconColorFor(style, badge, color));
  const name = pretty(id);
  const css = badgeCss(badge, color);
  if (!css) return { type: 'image', name, width: px, height: px, content: src, style: '', css: { objectFit: 'contain' } };
  const box = Math.round(px * 1.75);
  const off = Math.round((box - px) / 2);
  return {
    type: 'container',
    name: `${name} badge`,
    width: box,
    height: box,
    content: '',
    style: '',
    css,
    elements: [{ type: 'image', x: off, y: off, width: px, height: px, content: src, style: '', css: { objectFit: 'contain' } }],
  };
}

// --- data -----------------------------------------------------------------------
const cache = new Map();
async function getJson(url, signal) {
  if (cache.has(url)) return cache.get(url);
  const res = await fetch(url, { signal });
  if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
  const data = await res.json();
  cache.set(url, data);
  return data;
}

// All icon names in a set (cached for the session).
async function namesOf(prefix, signal) {
  const d = await getJson(`${API}/collection?prefix=${prefix}`, signal);
  return [...new Set([...(d.uncategorized || []), ...Object.values(d.categories || {}).flat()])];
}

// Rank names against keywords: a whole-word match beats a prefix, which beats
// a substring; earlier keywords (the user's own word) rank first.
function rank(names, words) {
  const scored = [];
  for (const n of names) {
    const parts = n.split('-');
    let best = Infinity;
    words.forEach((w, wi) => {
      const sc = parts.includes(w) || n === w ? 0 : n.startsWith(w) ? 1 : n.includes(w) ? 2 : Infinity;
      if (sc < Infinity) best = Math.min(best, wi * 3 + sc);
    });
    if (best < Infinity) scored.push([best, n.length, n]);
  }
  return scored.sort((x, y) => x[0] - y[0] || x[1] - y[1]).map((x) => x[2]);
}

// Icon ids for the current style + keywords (null = browse).
function useIcons(style, words, attempt) {
  const key = words ? words.join(' ') : '';
  const [state, setState] = useState({ loading: true, error: null, ids: [] });
  useEffect(() => {
    const ctrl = new AbortController();
    const t = setTimeout(
      async () => {
        setState((s) => ({ ...s, loading: true, error: null }));
        try {
          let ids;
          if (!key && style.browse) ids = style.browse();
          else {
            const per = await Promise.all(
              style.sources.map(async ([prefix, keep]) => {
                const names = (await namesOf(prefix, ctrl.signal)).filter(keep).sort();
                return (key ? rank(names, key.split(' ')) : names).map((n) => `${prefix}:${n}`);
              }),
            );
            // interleave the sets so one doesn't push the others off the page
            ids = [];
            for (let i = 0; ids.length < 600 && per.some((l) => i < l.length); i += 1) per.forEach((l) => l[i] && ids.push(l[i]));
          }
          setState({ loading: false, error: null, ids });
        } catch (err) {
          if (err.name !== 'AbortError') setState({ loading: false, error: err.status === 429 ? 'The icon library is busy right now — try again in a moment.' : 'Couldn’t reach the icon library — check your connection.', ids: [] });
        }
      },
      key ? 220 : 0,
    );
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [style, key, attempt]);
  return state;
}

function readRecent() {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, 10) : [];
  } catch {
    return [];
  }
}

// --- UI ---------------------------------------------------------------------------
function Chip({ active, onClick, children, title }) {
  return (
    <button
      type="button"
      title={title}
      aria-pressed={active}
      onClick={onClick}
      className={cx(
        'inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full text-[12px] font-medium whitespace-nowrap shrink-0 border transition-colors',
        active ? 'border-[var(--s-accent)] bg-[var(--s-active)] text-[var(--s-text)]' : 'border-[var(--s-border)] text-[var(--s-muted)] hover:text-[var(--s-text)] hover:bg-[var(--s-hover)]',
      )}
    >
      {children}
    </button>
  );
}

function IconTile({ id, style, badge, color, px, onInsert }) {
  const css = badgeCss(badge, color);
  const item = makeItem(id, style, badge, color, px);
  const thumbColor = iconColorFor(style, badge, color);
  // a white icon on a plain tile would vanish — preview it in slate
  const thumb = svgUrl(id, !css && thumbColor === '#ffffff' ? '#94a3b8' : thumbColor);
  return (
    <button
      type="button"
      draggable
      title={`${pretty(id)} — click to add, or drag`}
      onDragStart={(e) => {
        e.dataTransfer.setData(DRAG_MIME, JSON.stringify(item));
        e.dataTransfer.effectAllowed = 'copy';
      }}
      onClick={() => onInsert(id, item)}
      className="group relative flex items-center justify-center rounded-xl border border-[var(--s-border)] bg-[var(--s-raised)] transition-[border-color,box-shadow,transform] duration-200 hover:-translate-y-0.5 hover:border-[var(--s-accent)] hover:shadow-[0_6px_16px_-8px_rgba(0,0,0,0.35)] active:scale-95"
      style={{ aspectRatio: '1 / 1' }}
    >
      <span
        className="flex items-center justify-center w-[64%] h-[64%] transition-transform duration-200 group-hover:scale-110"
        style={css ? { ...css, borderRadius: css.borderRadius === 999 ? '50%' : css.borderRadius } : undefined}
      >
        <img src={thumb} alt="" loading="lazy" draggable={false} className={cx('pointer-events-none object-contain', css ? 'w-[56%] h-[56%]' : 'w-full h-full')} />
      </span>
    </button>
  );
}

export function IconLibrary({ q = '' }) {
  const a = useEditorActions();
  const [styleId, setStyleId] = useState('line');
  const [topic, setTopic] = useState('Essentials');
  const [own, setOwn] = useState('');
  const [swatch, setSwatch] = useState('#111113');
  const [badge, setBadge] = useState('plain');
  const [size, setSize] = useState('m');
  const [limit, setLimit] = useState(PAGE);
  const [recent, setRecent] = useState([]);
  const [attempt, setAttempt] = useState(0);
  const [brand] = useState(brandHex);

  useEffect(() => {
    const t = setTimeout(() => setRecent(readRecent()), 0);
    return () => clearTimeout(t);
  }, []);

  const style = STYLES.find((s) => s.id === styleId);
  const color = swatch === 'brand' ? brand : swatch;
  const px = SIZES.find((s) => s.id === size).px;
  // The panel's search box wins, then this box, then the topic chip.
  const typed = (q.trim() || own.trim()).toLowerCase().slice(0, 40);
  const query = typed || (topic === 'Essentials' ? '' : topic);
  const words = useMemo(() => {
    if (typed) {
      const base = typed.replace(/\s+/g, '-');
      return [...new Set([base, ...(SYNONYMS[base] || []), ...typed.split(/\s+/)])];
    }
    return TOPICS[topic] || null;
  }, [typed, topic]);
  const { loading, error, ids } = useIcons(style, words, attempt);
  const shown = ids.slice(0, limit);
  const recentHere = useMemo(() => recent.filter((id) => style.sources.some(([prefix, keep]) => id.startsWith(`${prefix}:`) && keep(id.slice(prefix.length + 1)))), [recent, style]);

  const reset = (fn) => (v) => {
    fn(v);
    setLimit(PAGE);
  };
  const insert = (id, item) => {
    a.insertAtCenter(item);
    const next = [id, ...recent.filter((x) => x !== id)].slice(0, 10);
    setRecent(next);
    try {
      localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    } catch {
      /* storage blocked */
    }
  };

  const tileProps = { style, badge, color, px, onInsert: insert };

  return (
    <div className="space-y-3">
      {/* Style — each chip shows its own sample. */}
      <div className="flex gap-1.5 overflow-x-auto pb-0.5 -mx-0.5 px-0.5" role="tablist" aria-label="Icon style">
        {STYLES.map((s) => (
          <Chip key={s.id} active={styleId === s.id} onClick={() => reset(setStyleId)(s.id)}>
            <img src={svgUrl(s.sample, s.mono ? (styleId === s.id ? color === '#ffffff' ? '#94a3b8' : color : '#94a3b8') : null)} alt="" className="w-3.5 h-3.5" draggable={false} />
            {s.label}
          </Chip>
        ))}
      </div>

      {/* Search (the panel's search box also searches icons). */}
      <label className="flex items-center gap-2 h-9 px-3 rounded-lg border border-[var(--s-border)] bg-[var(--s-raised)] focus-within:border-[var(--s-accent)]">
        <Search size={14} className="text-[var(--s-faint)] shrink-0" />
        <input
          value={q.trim() ? q : own}
          disabled={!!q.trim()}
          onChange={(e) => reset(setOwn)(e.target.value)}
          placeholder={`Search ${style.label.toLowerCase()} icons — rocket, chart, mail…`}
          className="w-full text-[13px] bg-transparent outline-none text-[var(--s-text)] placeholder:text-[var(--s-faint)] disabled:opacity-70"
        />
        {own && !q.trim() && (
          <button type="button" title="Clear" onClick={() => reset(setOwn)('')} className="text-[var(--s-faint)] hover:text-[var(--s-text)]">
            <X size={13} />
          </button>
        )}
      </label>

      {/* Topics */}
      {!q.trim() && !own.trim() && (
        <div className="flex gap-1.5 overflow-x-auto pb-0.5 -mx-0.5 px-0.5">
          {Object.keys(TOPICS).map((t) => (
            <Chip key={t} active={topic === t} onClick={() => reset(setTopic)(t)}>
              {t}
            </Chip>
          ))}
        </div>
      )}

      {/* Look: colour, badge, size */}
      <div className="space-y-2 p-2.5 rounded-xl border border-[var(--s-border)] bg-[var(--s-raised)]">
        {style.mono || badge !== 'plain' ? (
          <div className="flex items-center gap-1.5">
            <span className="w-12 text-[11.5px] text-[var(--s-muted)]">Colour</span>
            {SWATCHES.map(({ c, label }) => (
              <button
                key={label}
                type="button"
                title={label}
                aria-pressed={swatch === c}
                onClick={() => setSwatch(c)}
                className={cx('w-5 h-5 rounded-full border transition-shadow shrink-0', swatch === c ? 'shadow-[0_0_0_2px_var(--s-raised),0_0_0_4px_var(--s-accent)]' : 'border-[var(--s-border)]')}
                style={{ background: c === 'brand' ? brand : c }}
              />
            ))}
            <label title="Custom colour" className="relative w-5 h-5 rounded-full border border-[var(--s-border)] overflow-hidden shrink-0 cursor-pointer" style={{ background: 'conic-gradient(#ef4444, #f59e0b, #22c55e, #3b82f6, #a855f7, #ef4444)' }}>
              <input type="color" value={/^#[0-9a-f]{6}$/i.test(color) ? color : '#111113'} onChange={(e) => setSwatch(e.target.value)} className="absolute inset-0 opacity-0 cursor-pointer" />
            </label>
          </div>
        ) : null}
        <div className="flex items-center gap-1.5">
          <span className="w-12 text-[11.5px] text-[var(--s-muted)]">Badge</span>
          <div className="flex gap-1 flex-wrap">
            {BADGES.map((b) => (
              <button
                key={b.id}
                type="button"
                aria-pressed={badge === b.id}
                onClick={() => setBadge(b.id)}
                className={cx('h-6 px-2 rounded-md text-[11.5px] font-medium transition-colors', badge === b.id ? 'bg-[var(--s-panel)] text-[var(--s-text)] shadow-sm ring-1 ring-[var(--s-border)]' : 'text-[var(--s-muted)] hover:text-[var(--s-text)]')}
              >
                {b.label}
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="w-12 text-[11.5px] text-[var(--s-muted)]">Size</span>
          {SIZES.map((s) => (
            <button
              key={s.id}
              type="button"
              aria-pressed={size === s.id}
              title={`${s.px}px`}
              onClick={() => setSize(s.id)}
              className={cx('w-7 h-6 rounded-md text-[11.5px] font-semibold transition-colors', size === s.id ? 'bg-[var(--s-panel)] text-[var(--s-text)] shadow-sm ring-1 ring-[var(--s-border)]' : 'text-[var(--s-muted)] hover:text-[var(--s-text)]')}
            >
              {s.label}
            </button>
          ))}
          <span className="ml-auto text-[10.5px] text-[var(--s-faint)] tabular-nums">{px}px</span>
        </div>
      </div>

      {/* Recently used */}
      {recentHere.length > 0 && !query && (
        <div>
          <div className="flex items-center gap-1 mb-1.5 text-[11px] font-semibold text-[var(--s-faint)] uppercase tracking-wide">
            <Clock3 size={11} /> Recent
          </div>
          <div className="grid grid-cols-5 gap-1.5">
            {recentHere.slice(0, 5).map((id) => (
              <IconTile key={`r-${id}`} id={id} {...tileProps} />
            ))}
          </div>
        </div>
      )}

      {/* Results */}
      {error ? (
        <div className="flex items-start gap-2 py-3 text-[12.5px] text-[#ef4444]">
          <AlertCircle size={14} className="mt-0.5 shrink-0" />
          <span className="flex-1">{error}</span>
          <button type="button" onClick={() => setAttempt((n) => n + 1)} className="shrink-0 px-2 py-0.5 rounded-md text-[11.5px] font-semibold border border-[var(--s-border)] text-[var(--s-text)] hover:bg-[var(--s-hover)]">
            Try again
          </button>
        </div>
      ) : loading && !shown.length ? (
        <div className="grid grid-cols-5 gap-1.5" aria-label="Loading icons">
          {Array.from({ length: 15 }, (_, i) => (
            <span key={i} className="rounded-xl bg-[var(--s-hover)] animate-pulse" style={{ aspectRatio: '1 / 1', animationDelay: `${i * 40}ms` }} />
          ))}
        </div>
      ) : !shown.length ? (
        <p className="py-5 text-[12.5px] text-center text-[var(--s-muted)]">No {style.label.toLowerCase()} icons for “{query}” — try another word or style.</p>
      ) : (
        <>
          <div className={cx('grid grid-cols-5 gap-1.5 transition-opacity', loading && 'opacity-60')}>
            {shown.map((id) => (
              <IconTile key={id} id={id} {...tileProps} />
            ))}
          </div>
          {ids.length > limit && (
            <button type="button" onClick={() => setLimit((l) => l + PAGE)} className="w-full h-8 rounded-lg text-[12px] font-semibold border border-[var(--s-border)] text-[var(--s-muted)] hover:text-[var(--s-text)] hover:bg-[var(--s-hover)]">
              Show more icons
            </button>
          )}
          {loading && (
            <p className="flex items-center justify-center gap-1.5 text-[11.5px] text-[var(--s-faint)]">
              <Loader2 size={12} className="animate-spin" /> Updating…
            </p>
          )}
        </>
      )}
      <p className="text-[10.5px] text-[var(--s-faint)]">Open-source icons via Iconify ({style.id === 'line' || style.id === 'solid' || style.id === 'duotone' ? 'Phosphor, MIT' : style.id === 'colour' ? 'Fluent Color MIT, Streamline CC BY 4.0' : style.id === '3d' ? 'Fluent Emoji, MIT' : style.id === 'emoji' ? 'Noto Apache-2.0, Twemoji CC BY 4.0' : 'Line MD, SVG Spinners — MIT'}).</p>
    </div>
  );
}
