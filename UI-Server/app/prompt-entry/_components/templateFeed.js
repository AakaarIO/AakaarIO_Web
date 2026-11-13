'use client';

// Templates for the Build sidebar, chosen for the person who is signed in.
//
// The list comes from the template catalog (API-Server/app/catalog) instead
// of a fixed list, and is ordered by what this account has done:
//
//   Saved           templates they saved on the Templates page
//   Recently used   templates they used or opened, newest first
//   For you         the rest of the catalog, the categories they use most
//                   first, then the catalog's own recommended order
//
// A new or signed-out account has no signals, so it sees the catalog's
// recommended order under "Popular". If the API can't be reached, the
// built-in starter templates are shown so the sidebar is never empty.

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { catalog } from '@/lib/catalog';
import { accountId } from '@/lib/account';
import { TEMPLATES } from './data';

const SAVED_MAX = 4;
const RECENT_MAX = 4;
const FOR_YOU_MAX = 8;

/** A catalog template in the shape the sidebar and the page use. */
export function toSideTemplate(t) {
  return {
    id: t.id,
    name: t.name,
    desc: t.description || t.desc || '',
    prompt: t.prompt || '',
    category: t.category || '',
    mode: t.mode || '',
    pages: Array.isArray(t.pages) ? t.pages : [],
    source: 'catalog',
  };
}

const STARTERS = TEMPLATES.map((t) => ({ ...t, category: '', mode: '', pages: [], source: 'starter' }));

/** The built-in list, used when the catalog can't be loaded. */
export const STARTER_FEED = { groups: [{ id: 'popular', label: 'Popular', items: STARTERS }], status: 'offline' };

/**
 * Pure ranking (no I/O), so it can be tested on its own.
 * catalogItems: catalog templates in recommended order
 * favorites:    [{ id, saved_at }] newest first
 * recent:       [{ id, action, at }] newest first
 * history:      the account's prompt history ([{ template }])
 */
export function rankTemplates({ catalogItems = [], favorites = [], recent = [], history = [] }) {
  const items = catalogItems.filter((t) => t && t.id && t.prompt).map(toSideTemplate);
  const byId = new Map(items.map((t) => [t.id, t]));
  const taken = new Set();
  const pick = (ids, max) => {
    const out = [];
    for (const id of ids) {
      const t = byId.get(id);
      if (!t || taken.has(id)) continue;
      taken.add(id);
      out.push(t);
      if (out.length >= max) break;
    }
    return out;
  };

  const saved = pick(favorites.map((f) => f.id), SAVED_MAX);
  const used = pick(recent.map((r) => r.id), RECENT_MAX);

  // How much this account leans to each category.
  const weight = new Map();
  const lean = (id, w) => {
    const cat = byId.get(id)?.category;
    if (cat) weight.set(cat, (weight.get(cat) || 0) + w);
  };
  favorites.forEach((f) => lean(f.id, 3));
  recent.forEach((r) => lean(r.id, r.action === 'view' ? 1 : 2));
  history.forEach((h) => h?.template && lean(h.template, 2));
  const personal = weight.size > 0;

  const rest = items
    .map((t, i) => ({ t, i }))
    .filter(({ t }) => !taken.has(t.id))
    .sort((a, b) => (weight.get(b.t.category) || 0) - (weight.get(a.t.category) || 0) || a.i - b.i)
    .slice(0, FOR_YOU_MAX)
    .map(({ t }) => t);

  const groups = [
    { id: 'saved', label: 'Saved', items: saved },
    { id: 'recent', label: 'Recently used', items: used },
    { id: 'foryou', label: personal ? 'For you' : 'Popular', items: rest },
  ].filter((g) => g.items.length > 0);

  return { groups, personal };
}

/** Every template the feed knows about, for finding one by id. */
export function feedTemplates(feed) {
  return feed.groups.flatMap((g) => g.items);
}

/**
 * Loads and ranks the templates for the signed-in account. Reloads when the
 * account changes (sign-in or sign-out in another tab).
 */
function subscribeAccount(onChange) {
  const onStorage = (e) => {
    if (e.key === null || e.key === 'authToken') onChange();
  };
  window.addEventListener('storage', onStorage);
  return () => window.removeEventListener('storage', onStorage);
}

export function useTemplateFeed(history) {
  // null during the static render; the account id once in the browser
  const account = useSyncExternalStore(subscribeAccount, accountId, () => null);
  // what was loaded, and for which account (a stale answer is ignored)
  const [loaded, setLoaded] = useState({ account: null, signals: null });

  // Fetch once per account: the catalog (public) plus this account's saved
  // and recent templates. Each part can fail on its own.
  useEffect(() => {
    if (account === null) return undefined;
    const ctl = new AbortController();
    const signedIn = account !== 'guest';
    Promise.allSettled([
      catalog.templates({ sort: 'recommended', page_size: 60 }, ctl.signal),
      signedIn ? catalog.favorites() : Promise.resolve({ items: [] }),
      signedIn ? catalog.recent('template') : Promise.resolve({ items: [] }),
    ]).then(([all, favs, rec]) => {
      if (ctl.signal.aborted) return;
      const ok = all.status === 'fulfilled' && all.value?.items?.length > 0;
      setLoaded({
        account,
        signals: ok
          ? {
              catalogItems: all.value.items,
              favorites: favs.status === 'fulfilled' ? (favs.value.items || []).filter((f) => f.kind === 'template') : [],
              recent: rec.status === 'fulfilled' ? rec.value.items || [] : [],
            }
          : false, // false = offline: use the starters
      });
    });
    return () => ctl.abort();
  }, [account]);

  // Ranked on render, so a new history entry re-orders without a request.
  return useMemo(() => {
    if (account === null || loaded.account !== account) return { groups: [], status: 'loading' };
    if (!loaded.signals) return STARTER_FEED;
    const { groups, personal } = rankTemplates({ ...loaded.signals, history });
    return groups.length ? { groups, status: personal ? 'personal' : 'ready' } : STARTER_FEED;
  }, [account, loaded, history]);
}

/** Tell the catalog this account used a template (best effort, never blocks). */
export function trackTemplateUse(t) {
  if (t?.source === 'catalog') catalog.track('template', t.id, 'use');
}
