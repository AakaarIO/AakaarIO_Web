"use client";

import { useCallback, useState } from "react";
import { useConfirm } from "@/shared/components/ui/confirm-dialog";

/**
 * Close a form, but ask "Discard changes?" first when something was typed and
 * not saved (QA ORN-36: Escape used to throw a half-filled form away).
 *
 * `draft` is compared with what the form opened with; forms that save by
 * themselves pass `saves` so they close straight away.
 */
export function useDiscardGuard<T>(draft: T, onClose: () => void, { saves = false }: { saves?: boolean } = {}) {
  const confirm = useConfirm();
  const [opened] = useState(() => JSON.stringify(draft));
  const dirty = !saves && JSON.stringify(draft) !== opened;
  return useCallback(async () => {
    if (!dirty) return onClose();
    const discard = await confirm({
      title: "Discard changes?",
      description: "What you typed in this form hasn't been saved and will be lost.",
      confirmLabel: "Discard",
      cancelLabel: "Keep editing",
    });
    if (discard) onClose();
  }, [confirm, dirty, onClose]);
}
