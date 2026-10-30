'use client';

// Starting and following one deployment — shared by Deployer.io and the Code
// section's Deploy tab.
//
//   const run = useDeployRun({ onSettled, onError })
//   run.deploy(body)       POST a deployment and follow it
//   run.follow(dep)        follow an existing one (e.g. from history)
//   run.cancel(dep) / run.rollback(dep)
//   run.current, run.logs, run.busy, run.running
//
// While a deployment is in progress it polls its status and its log (cursor
// based, no duplicates) every 900 ms; when it settles it calls onSettled(dep).
// Everything shown comes from the server.

import { useCallback, useEffect, useRef, useState } from 'react';
import { api, IN_PROGRESS } from '@/lib/sitehost';

export function newIdempotencyKey(prefix = 'ui') {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function useDeployRun({ onSettled, onError } = {}) {
  const [current, setCurrent] = useState(null);
  const [logs, setLogs] = useState([]);
  const [busy, setBusy] = useState(false);
  const cursor = useRef(0);
  const settled = useRef(onSettled);
  const failed = useRef(onError);
  useEffect(() => {
    settled.current = onSettled;
    failed.current = onError;
  });

  const follow = useCallback((dep) => {
    cursor.current = 0;
    setLogs([]);
    setCurrent(dep);
  }, []);

  const currentId = current?.id;
  const following = !!current && (IN_PROGRESS.has(current.status) || logs.length === 0);
  useEffect(() => {
    if (!currentId || !following) return undefined;
    let stop = false;
    const tick = async () => {
      try {
        const [dep, page] = await Promise.all([api.deployment(currentId), api.logs(currentId, cursor.current)]);
        if (stop) return;
        if (page.logs.length) {
          cursor.current = page.next;
          setLogs((l) => [...l, ...page.logs].slice(-2000));
        }
        setCurrent(dep);
        if (!IN_PROGRESS.has(dep.status)) {
          settled.current?.(dep);
          return;
        }
      } catch (err) {
        if (!stop) failed.current?.(err);
        return;
      }
      if (!stop) setTimeout(tick, 900);
    };
    tick();
    return () => {
      stop = true;
    };
  }, [currentId, following]);

  const deploy = useCallback(
    async (body) => {
      setBusy(true);
      try {
        const dep = await api.deploy({ idempotency_key: newIdempotencyKey(), ...body });
        follow(dep);
        return dep;
      } catch (err) {
        failed.current?.(err);
        return null;
      } finally {
        setBusy(false);
      }
    },
    [follow],
  );

  const cancel = useCallback(async (dep) => {
    try {
      const next = await api.cancel(dep.id);
      setCurrent((c) => (c?.id === dep.id ? next : c));
      return next;
    } catch (err) {
      failed.current?.(err);
      return null;
    }
  }, []);

  const rollback = useCallback(
    async (dep) => {
      try {
        const next = await api.rollback(dep.id);
        follow(next);
        return next;
      } catch (err) {
        failed.current?.(err);
        return null;
      }
    },
    [follow],
  );

  return { current, logs, busy, running: !!current && IN_PROGRESS.has(current.status), deploy, follow, cancel, rollback, clear: () => follow(null) };
}
