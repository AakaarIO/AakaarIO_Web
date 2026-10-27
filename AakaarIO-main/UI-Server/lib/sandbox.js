'use client';

// lib/sandbox.js — render catalog component code in an isolated iframe.
//
// The iframe is `sandbox="allow-scripts"` WITHOUT allow-same-origin, so the
// code runs in an opaque origin: it can't read the app's cookies, storage,
// DOM or tokens, and can't navigate the parent. React, Babel and Tailwind are
// loaded from pinned CDN versions inside the frame.

const REACT = '18.3.1';
const BABEL = '7.25.6';
const TAILWIND = '4.0.0';

/** JSX file → code the in-frame Babel can run (imports → React globals, default export → App). */
function toRunnable(source) {
  let name = 'App';
  const body = source
    .replace(/^\s*import\s+[^;]+;?\s*$/gm, '')
    .replace(/export\s+default\s+function\s+([A-Za-z0-9_]+)/, (_, n) => {
      name = n;
      return `function ${n}`;
    })
    .replace(/export\s+default\s+/, 'const __Default = ');
  if (/const __Default = /.test(body)) name = '__Default';
  return `const { useState, useEffect, useMemo, useRef, useCallback, useReducer, Fragment } = React;\n${body}\nReactDOM.createRoot(document.getElementById('root')).render(<${name} />);`;
}

const esc = (s) => s.replace(/<\/script/gi, '<\\/script');

/** The full HTML document for a sandboxed preview. */
export function sandboxDoc(source, lang = 'jsx', { dark = true } = {}) {
  if (lang === 'svg') {
    return `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;height:100%;background:#0b0b0f;display:grid;place-items:center}svg{width:100%;height:100%}</style></head><body>${source}</body></html>`;
  }
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<script src="https://unpkg.com/react@${REACT}/umd/react.production.min.js" crossorigin></script>
<script src="https://unpkg.com/react-dom@${REACT}/umd/react-dom.production.min.js" crossorigin></script>
<script src="https://unpkg.com/@babel/standalone@${BABEL}/babel.min.js"></script>
<script src="https://unpkg.com/@tailwindcss/browser@${TAILWIND}"></script>
<style>html,body,#root{margin:0;height:100%;min-height:100%;background:${dark ? '#09090b' : '#ffffff'};font-family:ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif}#root>*{min-height:100%}</style>
</head><body><div id="root"></div>
<script>window.addEventListener('error',function(e){var p=document.createElement('pre');p.style.cssText='color:#fca5a5;padding:16px;font:12px monospace;white-space:pre-wrap';p.textContent='Preview error: '+(e.message||'unknown');document.body.replaceChildren(p)})</script>
<script type="text/babel" data-presets="react">${esc(toRunnable(source))}</script>
</body></html>`;
}

export const SANDBOX = 'allow-scripts';
