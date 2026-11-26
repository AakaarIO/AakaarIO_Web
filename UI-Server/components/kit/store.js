'use client';

// One tiny store for the kit's overlays, so any component can ask for a
// confirm dialog or a toast without a provider:
//
//   if (!(await confirmAction({ title: 'Delete this project?', confirmLabel: 'Delete' }))) return;
//   toast('Saved');  toast.error(friendlyError(err));
//   undoToast({ message: 'Project deleted', commit: () => api.delete(id), onUndo: restore });

import { useSyncExternalStore } from 'react';
import { friendlyError } from '@/lib/friendlyError';

let state = { confirm: null, toasts: [] };
const listeners = new Set();
const emit = (patch) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};
export const useKitState = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
    () => state
  );

export function confirmAction(options) {
  return new Promise((resolve) => {
    state.confirm?.resolve(false);
    emit({ confirm: { destructive: true, confirmLabel: 'Delete', cancelLabel: 'Cancel', ...options, resolve } });
  });
}
export function closeConfirm(ok) {
  state.confirm?.resolve(ok);
  emit({ confirm: null });
}

let nextId = 1;
export function dismissToast(id) {
  emit({ toasts: state.toasts.filter((t) => t.id !== id) });
}
function push(message, { tone = 'info', action, duration = 4000 } = {}) {
  const id = nextId++;
  emit({ toasts: [...state.toasts.slice(-3), { id, message, tone, action }] });
  setTimeout(() => dismissToast(id), duration);
  return id;
}
export const toast = (message, opts) => push(message, opts);
toast.error = (message, opts) => push(message, { tone: 'error', duration: 6000, ...opts });

/**
 * Delete with a grace period: remove the item from the screen first, then
 * call this. `commit` runs when the toast times out (or the page is left);
 * Undo calls `onUndo`. A failed commit puts the item back with a friendly error.
 */
export function undoToast({ message, commit, onUndo, duration = 5000, failMessage = 'Couldn’t delete that. It has been put back.' }) {
  let undone = false;
  let done = false;
  const run = async () => {
    if (undone || done) return;
    done = true;
    window.removeEventListener('pagehide', flush);
    try {
      await commit();
    } catch (err) {
      onUndo?.();
      toast.error(friendlyError(err, failMessage));
    }
  };
  const timer = setTimeout(run, duration);
  function flush() {
    clearTimeout(timer);
    run();
  }
  window.addEventListener('pagehide', flush);
  const id = push(message, {
    duration,
    action: {
      label: 'Undo',
      onClick: () => {
        if (done) return;
        undone = true;
        clearTimeout(timer);
        window.removeEventListener('pagehide', flush);
        dismissToast(id);
        onUndo?.();
      },
    },
  });
}
