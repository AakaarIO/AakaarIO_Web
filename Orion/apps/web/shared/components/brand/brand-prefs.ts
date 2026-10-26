"use client";

import { useSyncExternalStore } from "react";

/**
 * AakaarIO's appearance switches, read from the shared origin's storage so the
 * CRM obeys what the person set in AakaarIO → Settings:
 *
 *   aakaario:prompt-prefs  { cursor, glyphs }   target cursor, background glyphs
 *   aakaario:settings      { reduceMotion }     calm everything down
 *
 * Same keys and defaults as AakaarIO (app/prompt-entry/page.js, lib/userSettings.js).
 */
export type BrandPrefs = { cursor: boolean; glyphs: boolean; reduceMotion: boolean };

const PREFS_KEY = "aakaario:prompt-prefs";
const SETTINGS_KEY = "aakaario:settings";
const DEFAULTS: BrandPrefs = { cursor: true, glyphs: true, reduceMotion: false };

let cacheKey = "";
let cacheValue: BrandPrefs = DEFAULTS;

function readJson(key: string): Record<string, unknown> {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? "null");
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}

function read(): BrandPrefs {
  let raw = "";
  try {
    raw = `${localStorage.getItem(PREFS_KEY)}|${localStorage.getItem(SETTINGS_KEY)}`;
  } catch {
    return DEFAULTS;
  }
  if (raw === cacheKey) return cacheValue; // stable snapshot for React
  cacheKey = raw;
  const prefs = readJson(PREFS_KEY);
  const settings = readJson(SETTINGS_KEY);
  cacheValue = {
    cursor: prefs.cursor !== false,
    glyphs: prefs.glyphs !== false,
    reduceMotion: settings.reduceMotion === true,
  };
  return cacheValue;
}

function subscribe(onChange: () => void) {
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === PREFS_KEY || e.key === SETTINGS_KEY) onChange();
  };
  window.addEventListener("storage", onStorage); // changed in an AakaarIO tab
  return () => window.removeEventListener("storage", onStorage);
}

export function useBrandPrefs(): BrandPrefs {
  return useSyncExternalStore(subscribe, read, () => DEFAULTS);
}
