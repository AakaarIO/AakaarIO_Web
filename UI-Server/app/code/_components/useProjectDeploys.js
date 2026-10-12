'use client';

// The Code section's view of this project's real deployments (Site Host
// engine, lib/sitehost.js): what's live in each environment and the recent
// history. Deploying itself happens in Deployer.io — the Deploy buttons hand
// the workspace over (see runDeploy in page.js).
//
// Polls every 3 s while something is deploying, otherwise once a minute and
// whenever the tab regains focus. Errors (signed out, engine not running) are
// reported, never papered over with sample data.

import { useCallback, useEffect, useRef, useState } from 'react';
import { api, IN_PROGRESS, timeAgo } from '@/lib/sitehost';
import { ensureProjectId } from '@/lib/project';

const EMPTY = { status: 'idle', env: null, targets: {}, history: [], error: null, loading: true };

export function useProjectDeploys(enabled = true) {
  const [state, setState] = useState(EMPTY);
  const idRef = useRef('');

  const refresh = useCallback(async () => {
    if (!idRef.current) idRef.current = ensureProjectId();
    try {
      const [t, h] = await Promise.all([api.targets(idRef.current), api.history(idRef.current)]);
      const targets = Object.fromEntries(t.targets.filter((x) => x.url).map((x) => [x.env, { url: x.url, liveAt: x.live_at }]));
      const history = h.deployments.slice(0, 8).map((d) => ({
        id: d.id, env: d.env, status: d.status, commit: d.commit || d.id.slice(0, 7), when: timeAgo(d.created_at), url: d.deployment_url, error: d.error, raw: d,
      }));
      const active = h.deployments.find((d) => IN_PROGRESS.has(d.status));
      const live = h.deployments.find((d) => d.status === 'LIVE');
      setState({
        status: active ? 'running' : Object.keys(targets).length ? 'live' : 'idle',
        env: (active || live)?.env || null,
        targets,
        history,
        error: null,
        loading: false,
      });
    } catch (err) {
      setState((s) => ({ ...s, loading: false, error: { code: err.code || 'ERROR', message: err.message } }));
    }
  }, []);

  const running = state.status === 'running';
  useEffect(() => {
    if (!enabled) return undefined;
    const first = setTimeout(refresh, 0);
    const timer = setInterval(refresh, running ? 3000 : 60000);
    const onFocus = () => refresh();
    window.addEventListener('focus', onFocus);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [enabled, running, refresh]);

  return { ...state, refresh };
}
