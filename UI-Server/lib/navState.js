// lib/navState.js
//
// react-router let you pass data through navigation:
//     navigate('/editor', { state: { generatedElements, files } })
//     const { generatedElements } = useLocation().state
//
// Next.js App Router has no equivalent — router.push() carries no state. This
// module replaces that handoff with sessionStorage, which survives the client
// navigation and a page refresh, and is scoped to the tab.
//
// Usage:
//     setNavState('editor', { generatedElements, mode: 'frontend' })
//     router.push('/editor')
//
//     const state = readNavState('editor')          // keeps it (survives refresh)
//     const state = takeNavState('editor')          // reads once, then clears

const PREFIX = 'aakaario:nav:';

function canUseStorage() {
  try {
    return typeof window !== 'undefined' && !!window.sessionStorage;
  } catch {
    // Private mode / blocked site data throws on access, not just on write.
    return false;
  }
}

export function setNavState(key, value) {
  if (!canUseStorage()) return false;
  try {
    window.sessionStorage.setItem(PREFIX + key, JSON.stringify(value));
    return true;
  } catch {
    // Quota exceeded — a large generated design can be sizeable.
    return false;
  }
}

export function readNavState(key, fallback = null) {
  if (!canUseStorage()) return fallback;
  try {
    const raw = window.sessionStorage.getItem(PREFIX + key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

export function takeNavState(key, fallback = null) {
  const value = readNavState(key, fallback);
  clearNavState(key);
  return value;
}

export function clearNavState(key) {
  if (!canUseStorage()) return;
  try {
    window.sessionStorage.removeItem(PREFIX + key);
  } catch {
    /* nothing to do */
  }
}
