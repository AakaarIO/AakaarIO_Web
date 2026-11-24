'use client';

// lib/homeHref.js
//
// Where "home" is: the logo and every in-app back button use it. A signed-in
// user's home is Build (/prompt-entry); only a signed-out visitor goes to the
// landing page. Signing out still goes to "/" on purpose.
//
// The site is a static export, so the server render can't know about the
// token: it renders "/" and the browser switches to /prompt-entry right after
// hydration (useSyncExternalStore keeps both renders consistent). It also
// follows sign-in and sign-out in other tabs through the storage event.

import { useSyncExternalStore } from 'react';

export const APP_HOME = '/prompt-entry';
export const PUBLIC_HOME = '/';

export function isSignedIn() {
  try {
    return Boolean(localStorage.getItem('authToken'));
  } catch {
    return false; // storage blocked: treat as signed out
  }
}

export function homeHref() {
  return isSignedIn() ? APP_HOME : PUBLIC_HOME;
}

function subscribe(onChange) {
  const onStorage = (e) => {
    if (e.key === null || e.key === 'authToken') onChange();
  };
  window.addEventListener('storage', onStorage);
  return () => window.removeEventListener('storage', onStorage);
}

export function useHomeHref() {
  return useSyncExternalStore(subscribe, homeHref, () => PUBLIC_HOME);
}
