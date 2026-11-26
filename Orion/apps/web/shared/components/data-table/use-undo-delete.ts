"use client";

import { useCallback, useState } from "react";
import { undoToast } from "@/shared/components/ui/confirm-dialog";

/**
 * Delete with Undo for lists: rows hide at once, a toast offers Undo, and the
 * real delete runs only when the toast closes. `commit` should not throw for
 * failures it already reports (the optimistic mutations toast and roll back
 * on their own); once it settles the server list is the source of truth again.
 */
export function useUndoDelete() {
  const [hidden, setHidden] = useState<Set<string>>(() => new Set());

  const show = useCallback((ids: string[]) => {
    setHidden((current) => {
      const next = new Set(current);
      ids.forEach((id) => next.delete(id));
      return next;
    });
  }, []);

  const remove = useCallback(
    (ids: string[], { noun, commit }: { noun: [string, string]; commit: (ids: string[]) => Promise<unknown> }) => {
      if (!ids.length) return;
      setHidden((current) => new Set([...current, ...ids]));
      const [one, many] = noun;
      undoToast({
        message: `${ids.length === 1 ? `1 ${one}` : `${ids.length} ${many}`} deleted`,
        commit: async () => {
          try {
            await commit(ids);
          } finally {
            show(ids);
          }
        },
        onUndo: () => show(ids),
      });
    },
    [show],
  );

  return { hidden, remove };
}
