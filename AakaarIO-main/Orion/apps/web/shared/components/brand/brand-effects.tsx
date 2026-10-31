"use client";

import { useSyncExternalStore } from "react";
import { GlyphField } from "./glyph-field";
import { TargetCursor } from "./target-cursor";
import { useBrandPrefs } from "./brand-prefs";

/**
 * AakaarIO's builder effects in the CRM: the background glyph field and the
 * target-lock cursor. Each follows its switch in AakaarIO → Settings →
 * Appearance, and both bow to "Reduce motion" (AakaarIO's setting or the
 * system's). The cursor only appears with a mouse or trackpad.
 */

const query = (q: string) => () => typeof window !== "undefined" && window.matchMedia(q).matches;
function useMedia(q: string) {
  return useSyncExternalStore(
    (onChange) => {
      const m = window.matchMedia(q);
      m.addEventListener("change", onChange);
      return () => m.removeEventListener("change", onChange);
    },
    query(q),
    () => false,
  );
}

export function BrandEffects() {
  const prefs = useBrandPrefs();
  const systemReduced = useMedia("(prefers-reduced-motion: reduce)");
  const finePointer = useMedia("(pointer: fine)");
  const reduced = prefs.reduceMotion || systemReduced;
  return (
    <>
      {prefs.glyphs && <GlyphField reduced={reduced} />}
      {prefs.cursor && finePointer && !reduced && <TargetCursor />}
    </>
  );
}
