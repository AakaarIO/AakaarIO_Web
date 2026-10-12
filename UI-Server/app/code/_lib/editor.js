// Editor logic for the Code section: everything the editor, the explorer
// and the command palette compute from plain text. Pure functions — no DOM,
// no React — so they stay easy to reason about.
//
//   keyEdit        a key press → a text replacement (auto-indent, brackets,
//                  comment toggle, move/copy/delete lines …)
//   formatText     tidy whitespace; pretty-print JSON
//   diagnose       lightweight lint: unbalanced brackets, unused imports,
//                  invalid JSON/.env, console/debugger, TODO …
//   symbolsOf      outline of a file (functions, types, models, headings)
//   findInText     find (plain / regex / whole word / case) per line
//   lineDiff       added / modified / deleted lines against the committed copy
//   fuzzy          subsequence match with a score, for quick-open

export const OPEN = { '(': ')', '[': ']', '{': '}', '"': '"', "'": "'", '`': '`' };
const CLOSERS = new Set([')', ']', '}']);
const QUOTES = new Set(['"', "'", '`']);
const isWord = (c) => !!c && /[\w$]/.test(c);

export function lineColOf(text, pos) {
  let line = 1;
  let last = 0;
  for (let i = 0; i < pos && i < text.length; i++) {
    if (text.charCodeAt(i) === 10) {
      line++;
      last = i + 1;
    }
  }
  return { line, col: pos - last + 1 };
}

export function offsetOfLine(text, line) {
  let at = 0;
  for (let l = 1; l < line; l++) {
    const i = text.indexOf('\n', at);
    if (i < 0) return text.length;
    at = i + 1;
  }
  return at;
}

// Start of the line containing offset s. lastIndexOf('\n', -1) is treated as
// lastIndexOf('\n', 0), so at offset 0 a leading blank line would be "found"
// (review bug #2); offset 0 is always a line start.
const lineStart = (text, s) => (s <= 0 ? 0 : text.lastIndexOf('\n', s - 1) + 1);

// The whole lines covered by a selection: [a, b) with b at the line's end.
export function lineRange(text, s, e) {
  const a = lineStart(text, s);
  let end = e > s && text[e - 1] === '\n' ? e - 1 : e; // a selection ending at column 0 doesn't take that line
  const i = text.indexOf('\n', end);
  end = i < 0 ? text.length : i;
  return { a, b: end };
}

const commentPrefix = (lang) => (lang === 'env' ? '#' : lang === 'ts' || lang === 'js' || lang === 'prisma' || lang === 'css' ? (lang === 'css' ? null : '//') : null);

/**
 * A key press → an edit, or null to let the browser handle it.
 * The edit replaces text[from, to) with `insert`, then selects [selStart, selEnd]
 * in the new text. `move` alone just moves the caret (typing over a closer).
 */
export function keyEdit(e, text, s, en, { tabSize = 2, lang = 'ts' } = {}) {
  const { key } = e;
  const ctrl = e.ctrlKey || e.metaKey;
  const pad = ' '.repeat(tabSize);
  const hasSel = s !== en;

  // ── line operations ──
  if (key === 'Tab' && !ctrl && !e.altKey) {
    const multi = text.slice(s, en).includes('\n');
    if (e.shiftKey) return outdent(text, s, en, tabSize);
    if (multi) return indent(text, s, en, pad);
    return { from: s, to: en, insert: pad, selStart: s + pad.length, selEnd: s + pad.length };
  }
  if (ctrl && key === ']') return indent(text, s, en, pad);
  if (ctrl && key === '[') return outdent(text, s, en, tabSize);
  if (ctrl && key === '/') return toggleComment(text, s, en, lang);
  if (e.altKey && !ctrl && (key === 'ArrowUp' || key === 'ArrowDown')) return e.shiftKey ? copyLines(text, s, en, key === 'ArrowDown') : moveLines(text, s, en, key === 'ArrowUp');
  if (ctrl && e.shiftKey && (key === 'K' || key === 'k')) return deleteLines(text, s, en);
  if (ctrl && key === 'Enter') {
    const { a, b } = lineRange(text, s, en);
    const ind = /^[ \t]*/.exec(text.slice(a, b))[0];
    if (e.shiftKey) return { from: a, to: a, insert: `${ind}\n`, selStart: a + ind.length, selEnd: a + ind.length };
    return { from: b, to: b, insert: `\n${ind}`, selStart: b + 1 + ind.length, selEnd: b + 1 + ind.length };
  }

  if (ctrl || e.altKey) return null;

  // ── Enter: keep the indent; open a block between a bracket pair ──
  if (key === 'Enter') {
    const ls = lineStart(text, s);
    const ind = /^[ \t]*/.exec(text.slice(ls, s))[0];
    const before = text[s - 1];
    const after = text[en];
    const extra = before && '{(['.includes(before) ? pad : '';
    if (extra && after && OPEN[before] === after) {
      const mid = `\n${ind}${pad}`;
      return { from: s, to: en, insert: `${mid}\n${ind}`, selStart: s + mid.length, selEnd: s + mid.length };
    }
    const ins = `\n${ind}${extra}`;
    return { from: s, to: en, insert: ins, selStart: s + ins.length, selEnd: s + ins.length };
  }

  // ── Backspace: remove an empty pair together; smart-delete indent ──
  if (key === 'Backspace' && !hasSel && s > 0) {
    const before = text[s - 1];
    if (OPEN[before] && text[s] === OPEN[before]) return { from: s - 1, to: s + 1, insert: '', selStart: s - 1, selEnd: s - 1 };
    const ls = lineStart(text, s);
    const lead = text.slice(ls, s);
    if (lead.length >= tabSize && /^ +$/.test(lead) && lead.length % tabSize === 0) return { from: s - tabSize, to: s, insert: '', selStart: s - tabSize, selEnd: s - tabSize };
    return null;
  }

  // ── brackets and quotes ──
  if (key.length === 1 && lang !== 'md' && lang !== 'text') {
    if (hasSel && OPEN[key] && !(QUOTES.has(key) && lang === 'env')) {
      const inner = text.slice(s, en);
      return { from: s, to: en, insert: key + inner + OPEN[key], selStart: s + 1, selEnd: s + 1 + inner.length };
    }
    if ((CLOSERS.has(key) || QUOTES.has(key)) && text[s] === key && !hasSel) return { move: s + 1 };
    if (OPEN[key] && !hasSel) {
      const next = text[s];
      const prev = text[s - 1];
      const roomAfter = !next || /\s/.test(next) || CLOSERS.has(next) || next === ',' || next === ';' || next === ':';
      if (QUOTES.has(key)) {
        if (isWord(prev) || !roomAfter || (key === "'" && lang === 'json')) return null;
      } else if (!roomAfter) return null;
      return { from: s, to: s, insert: key + OPEN[key], selStart: s + 1, selEnd: s + 1 };
    }
  }
  return null;
}

function indent(text, s, e, pad) {
  const { a, b } = lineRange(text, s, e);
  const lines = text.slice(a, b).split('\n');
  let count = 0;
  const out = lines.map((l) => (l.trim() ? (count++, pad + l) : l));
  const firstIndented = lines[0].trim() ? pad.length : 0;
  return { from: a, to: b, insert: out.join('\n'), selStart: s + firstIndented, selEnd: e + pad.length * count };
}

function outdent(text, s, e, tab) {
  const { a, b } = lineRange(text, s, e);
  const lines = text.slice(a, b).split('\n');
  const removed = [];
  const out = lines.map((l) => {
    const m = /^(?: {1,}|\t)/.exec(l);
    const r = m ? Math.min(m[0] === '\t' ? 1 : m[0].length, tab) : 0;
    removed.push(r);
    return l.slice(r);
  });
  const total = removed.reduce((x, y) => x + y, 0);
  if (!total) return null;
  const ns = Math.max(a, s - removed[0]);
  return { from: a, to: b, insert: out.join('\n'), selStart: ns, selEnd: Math.max(ns, e - total) };
}

function toggleComment(text, s, e, lang) {
  const prefix = commentPrefix(lang);
  if (!prefix) return null;
  const { a, b } = lineRange(text, s, e);
  const lines = text.slice(a, b).split('\n');
  const body = lines.filter((l) => l.trim());
  if (!body.length) return null;
  const allCommented = body.every((l) => l.trimStart().startsWith(prefix));
  const minIndent = Math.min(...body.map((l) => /^[ \t]*/.exec(l)[0].length));
  const deltas = [];
  const out = lines.map((l) => {
    if (!l.trim()) {
      deltas.push(0);
      return l;
    }
    if (allCommented) {
      const i = l.indexOf(prefix);
      const len = prefix.length + (l[i + prefix.length] === ' ' ? 1 : 0);
      deltas.push(-len);
      return l.slice(0, i) + l.slice(i + len);
    }
    deltas.push(prefix.length + 1);
    return `${l.slice(0, minIndent)}${prefix} ${l.slice(minIndent)}`;
  });
  const total = deltas.reduce((x, y) => x + y, 0);
  return { from: a, to: b, insert: out.join('\n'), selStart: Math.max(a, s + deltas[0]), selEnd: Math.max(a, e + total) };
}

function moveLines(text, s, e, up) {
  const { a, b } = lineRange(text, s, e);
  const block = text.slice(a, b);
  if (up) {
    if (a === 0) return null;
    const pa = text.lastIndexOf('\n', a - 2) + 1;
    const prev = text.slice(pa, a - 1);
    return { from: pa, to: b, insert: `${block}\n${prev}`, selStart: s - prev.length - 1, selEnd: e - prev.length - 1 };
  }
  if (b >= text.length) return null;
  const ni = text.indexOf('\n', b + 1);
  const ne = ni < 0 ? text.length : ni;
  const next = text.slice(b + 1, ne);
  return { from: a, to: ne, insert: `${next}\n${block}`, selStart: s + next.length + 1, selEnd: e + next.length + 1 };
}

function copyLines(text, s, e, down) {
  const { a, b } = lineRange(text, s, e);
  const block = text.slice(a, b);
  const shift = down ? block.length + 1 : 0;
  return { from: a, to: b, insert: `${block}\n${block}`, selStart: s + shift, selEnd: e + shift };
}

function deleteLines(text, s, e) {
  const { a, b } = lineRange(text, s, e);
  if (b < text.length) return { from: a, to: b + 1, insert: '', selStart: a, selEnd: a };
  const from = Math.max(0, a - 1);
  return { from, to: b, insert: '', selStart: from, selEnd: from };
}

// ─── Formatting ─────────────────────────────────────────────────────
export function formatText(text, lang, tabSize = 2) {
  if (lang === 'json') {
    try {
      return `${JSON.stringify(JSON.parse(text), null, tabSize)}\n`;
    } catch {
      /* fall through: tidy whitespace only */
    }
  }
  const pad = ' '.repeat(tabSize);
  const lines = text.split('\n').map((l) => l.replace(/^\t+/, (t) => pad.repeat(t.length)).replace(/[ \t]+$/, ''));
  const out = [];
  let blank = 0;
  for (const l of lines) {
    blank = l === '' ? blank + 1 : 0;
    if (blank <= 2) out.push(l);
  }
  return `${out.join('\n').replace(/\n+$/, '')}\n`;
}

// ─── Diagnostics ────────────────────────────────────────────────────
// { line, col, endCol, severity: 'error' | 'warning' | 'info', message, source }
export function diagnose(text, lang) {
  const out = [];
  const push = (line, col, endCol, severity, message, source = lang, extra) => out.length < 40 && out.push({ line, col, endCol, severity, message, source, ...extra });
  const lines = text.split('\n');

  if (lang === 'json') {
    if (!text.trim()) return out;
    try {
      JSON.parse(text);
    } catch (err) {
      const msg = String(err.message || 'Invalid JSON');
      let pos = /position (\d+)/.exec(msg)?.[1];
      let lc = /line (\d+) column (\d+)/.exec(msg);
      if (lc) push(Number(lc[1]), Number(lc[2]), Number(lc[2]) + 1, 'error', msg.replace(/ in JSON.*$/, '').replace(/\s*\(line.*$/, ''), 'json');
      else {
        const at = lineColOf(text, pos != null ? Number(pos) : text.length);
        push(at.line, at.col, at.col + 1, 'error', msg.replace(/ in JSON at position.*$/, ''), 'json');
      }
    }
    return out;
  }

  if (lang === 'env') {
    const seen = new Map();
    lines.forEach((l, i) => {
      if (!l.trim() || l.trim().startsWith('#')) return;
      const eq = l.indexOf('=');
      if (eq < 0) return push(i + 1, 1, l.length + 1, 'error', 'Expected KEY=value', 'env');
      const k = l.slice(0, eq).trim();
      if (/\s/.test(k) || !k) push(i + 1, 1, eq + 1, 'error', 'Variable names cannot contain spaces', 'env');
      else if (seen.has(k)) push(i + 1, 1, eq + 1, 'warning', `Duplicate variable ${k} (first on line ${seen.get(k)})`, 'env');
      else seen.set(k, i + 1);
    });
    return out;
  }

  if (lang !== 'ts' && lang !== 'js' && lang !== 'prisma') return out;

  // brackets, ignoring strings and comments
  const stack = [];
  let state = null; // null | 'block' | "'" | '"' | '`'
  for (let li = 0; li < lines.length; li++) {
    const l = lines[li];
    if ((state === "'" || state === '"') && lang !== 'prisma') state = null; // a quote never spans lines (JSX text may hold an apostrophe)
    for (let c = 0; c < l.length; c++) {
      const ch = l[c];
      if (state === 'block') {
        if (ch === '*' && l[c + 1] === '/') {
          state = null;
          c++;
        }
        continue;
      }
      if (state) {
        if (ch === '\\') c++;
        else if (ch === state) state = null;
        continue;
      }
      if (ch === '/' && l[c + 1] === '/') break;
      if (ch === '/' && l[c + 1] === '*') {
        state = 'block';
        c++;
        continue;
      }
      if (QUOTES.has(ch)) {
        // "don't" inside JSX text, or a lone quote: only treat it as a string if it closes on this line
        if (ch !== '`' && !closesOnLine(l, c, ch)) continue;
        state = ch;
        continue;
      }
      if (ch === '(' || ch === '[' || ch === '{') stack.push({ ch, line: li + 1, col: c + 1 });
      else if (CLOSERS.has(ch)) {
        const top = stack[stack.length - 1];
        if (!top) push(li + 1, c + 1, c + 2, 'error', `Unexpected '${ch}'`);
        else if (OPEN[top.ch] !== ch) {
          push(li + 1, c + 1, c + 2, 'error', `Expected '${OPEN[top.ch]}' to close '${top.ch}' from line ${top.line}`);
          stack.pop();
        } else stack.pop();
      }
    }
  }
  for (const o of stack) push(o.line, o.col, o.col + 1, 'error', `Unclosed '${o.ch}'`);

  if (lang === 'prisma') return out;

  // unused imports (single-line imports only)
  lines.forEach((l, i) => {
    const m = /^\s*import\s+(?:type\s+)?(?:([A-Za-z_$][\w$]*)\s*,?\s*)?(?:\{([^}]*)\})?(?:\s*\*\s*as\s+([A-Za-z_$][\w$]*))?\s*from\s+['"]/.exec(l);
    if (!m) return;
    const names = [];
    if (m[1]) names.push(m[1]);
    if (m[3]) names.push(m[3]);
    if (m[2]) {
      for (const part of m[2].split(',')) {
        const p = part.trim().replace(/^type\s+/, '');
        if (!p) continue;
        names.push(p.includes(' as ') ? p.split(/\s+as\s+/)[1].trim() : p);
      }
    }
    const rest = text.slice(0, text.indexOf(l)) + text.slice(text.indexOf(l) + l.length);
    for (const n of names) {
      if (!/^[A-Za-z_$][\w$]*$/.test(n)) continue;
      if (new RegExp(`(?<![\\w$])${n.replace(/\$/g, '\\$')}(?![\\w$])`).test(rest)) continue;
      const col = l.indexOf(n) + 1;
      push(i + 1, col, col + n.length, 'warning', `'${n}' is declared but its value is never read`, 'ts', { fix: 'unused-import', name: n });
    }
  });

  lines.forEach((l, i) => {
    const code = l.replace(/\/\/.*$/, '');
    let m = /\bconsole\.(log|debug|trace)\b/.exec(code);
    if (m) push(i + 1, m.index + 1, m.index + m[0].length + 1, 'warning', `Unexpected console statement (console.${m[1]})`, 'ts', /^\s*console\.\w+\(.*\);?\s*$/.test(l) ? { fix: 'console' } : undefined);
    m = /\bdebugger\b/.exec(code);
    if (m) push(i + 1, m.index + 1, m.index + 9, 'warning', 'Unexpected debugger statement', 'ts');
    m = /(?:^|\s)(var)\s+[A-Za-z_$]/.exec(code);
    if (m) push(i + 1, m.index + m[0].indexOf('var') + 1, m.index + m[0].indexOf('var') + 4, 'warning', "Unexpected 'var' — use 'let' or 'const'", 'ts', { fix: 'var' });
    m = /[^=!<>]==[^=]/.exec(code.replace(/(["'`])(?:\\.|(?!\1).)*\1/g, (s) => ' '.repeat(s.length)));
    if (m) push(i + 1, m.index + 2, m.index + 4, 'warning', "Expected '===' and instead saw '=='", 'ts', { fix: 'eqeq' });
    m = /\/\/\s*(TODO|FIXME|HACK)\b:?\s*(.*)$/.exec(l);
    if (m) push(i + 1, m.index + 1, l.length + 1, 'info', `${m[1]}${m[2] ? `: ${m[2]}` : ''}`, 'todo');
  });
  return out;
}

function closesOnLine(line, from, q) {
  for (let i = from + 1; i < line.length; i++) {
    if (line[i] === '\\') i++;
    else if (line[i] === q) return true;
  }
  return false;
}

// ─── Quick fixes ────────────────────────────────────────────────────
export const FIX_LABEL = {
  'unused-import': 'Remove unused import',
  eqeq: "Use '===' instead",
  var: "Use 'let' instead",
  console: 'Remove console statement',
};

// Apply the fix a diagnostic offers; returns the new text.
export function applyFix(text, d) {
  const lines = text.split('\n');
  const i = d.line - 1;
  const l = lines[i];
  if (l == null) return text;
  if (d.fix === 'eqeq') lines[i] = `${l.slice(0, d.col - 1)}===${l.slice(d.col + 1)}`;
  else if (d.fix === 'var') lines[i] = `${l.slice(0, d.col - 1)}let${l.slice(d.col + 2)}`;
  else if (d.fix === 'console') lines.splice(i, 1); // only offered for a line that is just the statement
  else if (d.fix === 'unused-import') {
    const m = /^(\s*import\s+(?:type\s+)?)(?:([A-Za-z_$][\w$]*)\s*,?\s*)?(?:\{([^}]*)\})?(?:\s*\*\s*as\s+([A-Za-z_$][\w$]*))?(\s*from\s+['"].*)$/.exec(l);
    if (!m) return text;
    const def = m[2] === d.name ? null : m[2];
    const ns = m[4] === d.name ? null : m[4];
    const named = (m[3] || '')
      .split(',')
      .map((p) => p.trim())
      .filter((p) => p && (p.includes(' as ') ? p.split(/\s+as\s+/)[1].trim() : p.replace(/^type\s+/, '')) !== d.name);
    const parts = [def, ns && `* as ${ns}`, named.length ? `{ ${named.join(', ')} }` : null].filter(Boolean);
    if (!parts.length) lines.splice(i, 1);
    else lines[i] = `${m[1]}${parts.join(', ')} ${m[5].trim()}`;
  }
  return lines.join('\n');
}

// Apply the safe quick fixes (re-checking after each, bottom-up). Removing
// console statements is left to you: it's one fix at a time.
export function fixAll(text, lang) {
  let count = 0;
  for (let n = 0; n < 60; n++) {
    const fixable = diagnose(text, lang).filter((d) => d.fix && d.fix !== 'console');
    if (!fixable.length) break;
    const next = applyFix(text, fixable[fixable.length - 1]);
    if (next === text) break;
    text = next;
    count++;
  }
  return { text, count };
}

// ─── Outline ────────────────────────────────────────────────────────
export function symbolsOf(text, lang) {
  const out = [];
  const lines = text.split('\n');
  lines.forEach((l, i) => {
    let m;
    if (lang === 'ts' || lang === 'js') {
      if ((m = /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)/.exec(l))) out.push({ name: m[1], kind: 'function', line: i + 1 });
      else if ((m = /^\s*(?:export\s+)?(?:declare\s+)?(interface|type|class|enum)\s+([A-Za-z_$][\w$]*)/.exec(l))) out.push({ name: m[2], kind: m[1], line: i + 1 });
      else if ((m = /^(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(.*)$/.exec(l))) {
        const arrow = /^(?:async\s*)?(?:\([^)]*\)|[\w$]+)\s*(?::[^=]+)?=>|^(?:async\s*)?function\b|^route\./.test(m[2]);
        out.push({ name: m[1], kind: arrow ? 'function' : 'variable', line: i + 1 });
      }
    } else if (lang === 'prisma') {
      if ((m = /^\s*(model|enum|generator|datasource|type)\s+([A-Za-z_]\w*)/.exec(l))) out.push({ name: m[2], kind: m[1] === 'model' ? 'model' : m[1], line: i + 1 });
    } else if (lang === 'md') {
      if ((m = /^(#{1,4})\s+(.*)$/.exec(l))) out.push({ name: m[2], kind: 'heading', line: i + 1, depth: m[1].length - 1 });
    } else if (lang === 'json') {
      if ((m = /^ {1,4}"([^"]+)"\s*:/.exec(l)) && /^( {2}|\t)"/.test(l)) out.push({ name: m[1], kind: 'property', line: i + 1 });
    } else if (lang === 'env') {
      if ((m = /^([A-Z_][A-Z0-9_]*)\s*=/.exec(l))) out.push({ name: m[1], kind: 'variable', line: i + 1 });
    }
  });
  return out;
}

// ─── Find ───────────────────────────────────────────────────────────
export function buildMatcher(query, { caseSensitive = false, regex = false, wholeWord = false } = {}) {
  if (!query) return null;
  try {
    let src = regex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (wholeWord) src = `(?<![\\w$])(?:${src})(?![\\w$])`;
    return new RegExp(src, caseSensitive ? 'g' : 'gi');
  } catch {
    return null;
  }
}

// Matches per line: [{ line (1-based), start, end }] — single-line matches.
export function findInText(text, query, opts) {
  const re = buildMatcher(query, opts);
  if (!re) return [];
  const out = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length && out.length < 2000; i++) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(lines[i])) && out.length < 2000) {
      if (m[0] === '') {
        re.lastIndex++;
        continue;
      }
      out.push({ line: i + 1, start: m.index, end: m.index + m[0].length });
    }
  }
  return out;
}

export function findInFiles(contents, query, opts) {
  const re = buildMatcher(query, opts);
  if (!re) return [];
  const out = [];
  let total = 0;
  for (const [path, text] of Object.entries(contents)) {
    const matches = [];
    const lines = text.split('\n');
    for (let i = 0; i < lines.length && total < 800; i++) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(lines[i])) && total < 800) {
        if (m[0] === '') {
          re.lastIndex++;
          continue;
        }
        matches.push({ line: i + 1, start: m.index, end: m.index + m[0].length, text: lines[i] });
        total++;
      }
    }
    if (matches.length) out.push({ path, matches });
  }
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

export function replaceInText(text, query, replacement, opts) {
  const re = buildMatcher(query, opts);
  if (!re) return { text, count: 0 };
  let count = 0;
  const next = text
    .split('\n')
    .map((l) => l.replace(re, (...args) => (count++, opts?.regex ? expand(replacement, args) : replacement)))
    .join('\n');
  return { text: next, count };
}

// $N / $& expansion for regex Replace. args are String.replace's callback
// arguments: (match, p1..pN, offset, string[, groups]). Unmatched groups are
// undefined and must keep their slot, or every later $N shifts (review bug #3).
export function expand(tpl, args) {
  const tail = typeof args[args.length - 1] === 'object' && args[args.length - 1] !== null ? 3 : 2;
  const groups = args.slice(0, -tail);
  return tpl.replace(/\$(\d+|&)/g, (_, g) => (g === '&' ? groups[0] : groups[Number(g)]) ?? '');
}

// ─── Diff against the committed copy ────────────────────────────────
export function lineDiff(base, cur) {
  const res = { added: new Set(), modified: new Set(), deleted: new Set() };
  if (base == null) return res;
  if (base === cur) return res;
  const A = base.split('\n');
  const B = cur.split('\n');
  let p = 0;
  while (p < A.length && p < B.length && A[p] === B[p]) p++;
  let ea = A.length;
  let eb = B.length;
  while (ea > p && eb > p && A[ea - 1] === B[eb - 1]) {
    ea--;
    eb--;
  }
  const a = A.slice(p, ea);
  const b = B.slice(p, eb);
  if (!a.length && !b.length) return res;
  if (a.length * b.length > 160000) {
    // too big for an exact diff: treat the changed block as modified
    for (let j = 0; j < b.length; j++) res.modified.add(p + j + 1);
    if (!b.length) res.deleted.add(p + 1);
    return res;
  }
  // LCS table
  const n = a.length;
  const m = b.length;
  const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  let i = 0;
  let j = 0;
  let dels = 0;
  let adds = [];
  const flush = (at) => {
    const paired = Math.min(dels, adds.length);
    adds.forEach((ln, k) => (k < paired ? res.modified.add(ln) : res.added.add(ln)));
    if (dels > adds.length) res.deleted.add(at);
    dels = 0;
    adds = [];
  };
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) {
      if (dels || adds.length) flush(p + j + 1);
      i++;
      j++;
    } else if (j < m && (i === n || dp[i][j + 1] >= dp[i + 1][j])) adds.push(p + 1 + j++);
    else {
      dels++;
      i++;
    }
  }
  if (dels || adds.length) flush(p + m + 1);
  return res;
}

// Every line of a diff: { t: '=' | '-' | '+', a, b, text } (a / b are the
// old / new line numbers). `base` null means a brand-new file.
export function diffLines(base, cur) {
  const A = base == null ? [] : base.split('\n');
  const B = cur == null ? [] : cur.split('\n');
  const rows = [];
  let p = 0;
  while (p < A.length && p < B.length && A[p] === B[p]) p++;
  let ea = A.length;
  let eb = B.length;
  while (ea > p && eb > p && A[ea - 1] === B[eb - 1]) {
    ea--;
    eb--;
  }
  for (let i = 0; i < p; i++) rows.push({ t: '=', a: i + 1, b: i + 1, text: A[i] });
  const a = A.slice(p, ea);
  const b = B.slice(p, eb);
  if (a.length * b.length > 160000) {
    a.forEach((text, i) => rows.push({ t: '-', a: p + i + 1, b: null, text }));
    b.forEach((text, j) => rows.push({ t: '+', a: null, b: p + j + 1, text }));
  } else {
    const n = a.length;
    const m = b.length;
    const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    let i = 0;
    let j = 0;
    const dels = [];
    const adds = [];
    const flush = () => {
      dels.forEach((x) => rows.push(x));
      adds.forEach((x) => rows.push(x));
      dels.length = 0;
      adds.length = 0;
    };
    while (i < n || j < m) {
      if (i < n && j < m && a[i] === b[j]) {
        flush();
        rows.push({ t: '=', a: p + i + 1, b: p + j + 1, text: a[i] });
        i++;
        j++;
      } else if (j < m && (i === n || dp[i][j + 1] >= dp[i + 1][j])) adds.push({ t: '+', a: null, b: p + j + 1, text: b[j++] });
      else dels.push({ t: '-', a: p + i + 1, b: null, text: a[i++] });
    }
    flush();
  }
  for (let k = 0; k < A.length - ea; k++) rows.push({ t: '=', a: ea + k + 1, b: eb + k + 1, text: A[ea + k] });
  return rows;
}

// ─── Fuzzy match ────────────────────────────────────────────────────
// Subsequence match, case-insensitive. Every place the first letter occurs
// is tried as the start (so "theme" lines up with the word Theme, not with
// the t in "Switch"), and the best alignment wins: consecutive characters
// and matches at the start of a path segment / word score higher, and so do
// matches inside the file name and short results. `gaps` is how many
// characters were skipped between matched ones (callers can demand tight
// matches).
export function fuzzy(query, text) {
  if (!query) return { score: 0, idx: [], gaps: 0 };
  const q = query.toLowerCase();
  const t = text.toLowerCase();
  const base = text.lastIndexOf('/') + 1;
  let best = null;
  let tried = 0;
  for (let start = t.indexOf(q[0]); start >= 0 && tried < 40; start = t.indexOf(q[0], start + 1), tried++) {
    const idx = [start];
    let score = 1;
    let gaps = 0;
    let prev = start;
    let ok = true;
    if (start === 0 || /[\/._\-\s(]/.test(t[start - 1])) score += 4;
    for (let qi = 1; qi < q.length; qi++) {
      const at = t.indexOf(q[qi], prev + 1);
      if (at < 0) {
        ok = false;
        break;
      }
      idx.push(at);
      gaps += at - prev - 1;
      score += 1;
      if (at === prev + 1) score += 3;
      if (/[\/._\-\s(]/.test(t[at - 1])) score += 4;
      prev = at;
    }
    if (!ok) break; // no later start can match either
    if (idx[0] >= base) score += 6; // starts in the file name
    if (gaps === 0) score += 8; // a contiguous run
    score -= gaps * 0.15 + text.length * 0.02;
    if (!best || score > best.score) best = { score, idx, gaps };
  }
  return best;
}

// ─── Misc ───────────────────────────────────────────────────────────
export const baseName = (p) => p.split('/').pop();
export const dirName = (p) => p.split('/').slice(0, -1).join('/');
export const extOf = (p) => {
  const b = baseName(p);
  const i = b.lastIndexOf('.');
  return i > 0 ? b.slice(i + 1).toLowerCase() : '';
};

export function template(path) {
  const name = baseName(path).replace(/\.[^.]+$/, '');
  const Pascal = name.replace(/(^|[-_ .])(\w)/g, (_, __, c) => c.toUpperCase()).replace(/[^A-Za-z0-9]/g, '') || 'Component';
  switch (extOf(path)) {
    case 'tsx':
    case 'jsx':
      return /^(page|layout)$/.test(name)
        ? `export default function ${/page/.test(name) ? 'Page' : 'Layout'}(${/layout/.test(name) ? '{ children }' : ''}) {\n  return (\n    <main>\n      ${/layout/.test(name) ? '{children}' : 'New page'}\n    </main>\n  );\n}\n`
        : `export function ${Pascal}() {\n  return <div>${Pascal}</div>;\n}\n`;
    case 'ts':
    case 'js':
      return `export {};\n`;
    case 'json':
      return '{\n  \n}\n';
    case 'md':
      return `# ${name}\n`;
    default:
      return '';
  }
}
