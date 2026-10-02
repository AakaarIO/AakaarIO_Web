// Small, dependency-free highlighter for the files the agents write and the
// ones people add: TS/TSX/JS, JSON, Prisma, CSS, Markdown and .env.
// Returns [className, text] tokens per line; the class names are
//   kw kw2 str tag cm num key type fn prop head
// and map to the editor theme's --syn-* colours (ide.module.css).

const KEYWORDS = new Set([
  'import', 'from', 'export', 'default', 'async', 'function', 'const', 'let', 'var', 'await', 'return', 'if', 'else',
  'new', 'true', 'false', 'null', 'undefined', 'for', 'while', 'do', 'switch', 'case', 'break', 'continue', 'try',
  'catch', 'finally', 'throw', 'typeof', 'instanceof', 'of', 'in', 'as', 'void', 'this', 'super', 'delete', 'yield',
  'static', 'public', 'private', 'protected', 'readonly', 'satisfies', 'keyof', 'describe', 'it', 'expect', 'model',
  'generator', 'datasource',
]);
// Declarations that introduce a type, in their own colour.
const KEYWORDS2 = new Set(['interface', 'type', 'class', 'enum', 'extends', 'implements', 'namespace', 'declare', 'abstract']);
const TYPES = new Set([
  'String', 'Int', 'Float', 'Boolean', 'DateTime', 'Json', 'BigInt', 'Bytes', 'Decimal',
  'string', 'number', 'boolean', 'any', 'unknown', 'never', 'object', 'bigint', 'symbol',
  'Promise', 'Array', 'Record', 'Partial', 'Readonly', 'Omit', 'Pick', 'Map', 'Set',
]);
const AFTER_TYPE_WORD = new Set(['interface', 'type', 'class', 'enum', 'new', 'extends', 'implements', 'as', 'model', 'enum']);

export function languageOf(path) {
  const base = path.split('/').pop();
  if (/^\.env/.test(base) || /\.env(\.|$)/.test(base)) return 'env';
  const ext = base.includes('.') ? base.split('.').pop().toLowerCase() : '';
  if (ext === 'ts' || ext === 'tsx' || ext === 'mts' || ext === 'cts') return 'ts';
  if (ext === 'js' || ext === 'jsx' || ext === 'mjs' || ext === 'cjs') return 'js';
  if (ext === 'json' || ext === 'jsonc') return 'json';
  if (ext === 'prisma') return 'prisma';
  if (ext === 'md' || ext === 'mdx') return 'md';
  if (ext === 'css' || ext === 'scss') return 'css';
  return 'text';
}

// The language picker's options.
export const LANGUAGES = [
  { id: 'ts', label: 'TypeScript' },
  { id: 'js', label: 'JavaScript' },
  { id: 'json', label: 'JSON' },
  { id: 'prisma', label: 'Prisma' },
  { id: 'css', label: 'CSS' },
  { id: 'md', label: 'Markdown' },
  { id: 'env', label: 'Dotenv' },
  { id: 'text', label: 'Plain Text' },
];
export const languageLabel = (id) => LANGUAGES.find((l) => l.id === id)?.label || 'Plain Text';

export function highlightLine(line, lang) {
  if (lang === 'text' || !line) return [['', line]];
  if (lang === 'md') return markdown(line);
  if (lang === 'env') {
    const i = line.indexOf('=');
    if (line.trim().startsWith('#')) return [['cm', line]];
    return i < 0 ? [['', line]] : [['key', line.slice(0, i)], ['', '='], ['str', line.slice(i + 1)]];
  }
  if (lang === 'css') return css(line);
  if (/^\s*(\/\/|\*|\/\*)/.test(line)) return [['cm', line]];

  const out = [];
  const re = /("(?:[^"\\]|\\.)*"?|'(?:[^'\\]|\\.)*'?|`(?:[^`\\]|\\.)*`?)|(\/\/.*$|\/\*.*?\*\/|\/\*.*$)|(\b\d[\d_]*(?:\.\d+)?\b)|(@\w+(?:\.\w+)?)|(<\/?[A-Za-z][\w.]*)|(\b[A-Za-z_$][\w$]*\b)|(\s+)|([^\sA-Za-z_$"'`\d])/g;
  let m;
  let prev = ''; // the previous meaningful token
  let first = true;
  while ((m = re.exec(line))) {
    const rest = line.slice(re.lastIndex);
    if (m[1]) {
      // JSON keys read as keys, not strings.
      const isKey = lang === 'json' && /^\s*:/.test(rest);
      out.push([isKey ? 'key' : 'str', m[1]]);
    } else if (m[2]) out.push(['cm', m[2]]);
    else if (m[3]) out.push(['num', m[3]]);
    else if (m[4]) out.push(['kw', m[4]]);
    else if (m[5]) {
      // `<Product` after an identifier is a generic, not a tag
      if (/[\w$)\]]$/.test(line.slice(0, m.index))) {
        out.push(['', '<'], [m[5].length > 1 && /^[A-Z]/.test(m[5].slice(1)) ? 'type' : '', m[5].slice(1)]);
      } else out.push(['tag', m[5]]);
    } else if (m[6]) {
      const w = m[6];
      let cls = '';
      if (lang === 'json') cls = w === 'true' || w === 'false' || w === 'null' ? 'kw' : '';
      else if (KEYWORDS.has(w)) cls = 'kw';
      else if (KEYWORDS2.has(w)) cls = 'kw2';
      else if (TYPES.has(w)) cls = 'type';
      else if (AFTER_TYPE_WORD.has(prev) && /^[A-Z]/.test(w)) cls = 'tag';
      else if (/^\s*\(/.test(rest) || prev === 'function') cls = prev === '.' || prev === 'function' || /^[a-z_$]/.test(w) ? 'fn' : 'tag';
      else if (/^:(?!:)/.test(rest) && prev !== '?') cls = 'prop';
      else if (lang === 'prisma' && first && /^\s/.test(line)) cls = 'prop';
      else if (/^[A-Z][a-z]/.test(w) && (prev === ':' || prev === '<' || prev === '|' || prev === '&')) cls = 'type';
      out.push([cls, w]);
      prev = w;
      first = false;
      continue;
    } else if (m[7]) {
      out.push(['', m[7]]);
      continue;
    } else out.push(['', m[8]]);
    if (!/^\s+$/.test(m[0])) prev = m[0];
    first = false;
  }
  return out;
}

function markdown(line) {
  if (/^#{1,6}\s/.test(line)) return [['head', line]];
  if (/^>/.test(line) || /^```/.test(line)) return [['cm', line]];
  const out = [];
  const re = /(`[^`]*`)|(\[[^\]]*\]\([^)]*\))|(\*\*[^*]+\*\*)|^(\s*(?:[-*+]|\d+\.)\s)/g;
  let last = 0;
  let m;
  while ((m = re.exec(line))) {
    if (m.index > last) out.push(['', line.slice(last, m.index)]);
    out.push([m[1] ? 'str' : m[2] ? 'tag' : m[3] ? 'head' : 'kw', m[0]]);
    last = re.lastIndex;
  }
  if (last < line.length) out.push(['', line.slice(last)]);
  return out.length ? out : [['', line]];
}

function css(line) {
  if (/^\s*(\/\*|\*)/.test(line)) return [['cm', line]];
  const out = [];
  const re = /(\/\*.*?\*\/)|("[^"]*"|'[^']*')|(#[0-9a-fA-F]{3,8}\b|\b\d+(?:\.\d+)?(?:px|rem|em|%|vh|vw|s|ms|deg)?\b)|(@[\w-]+)|([.#][A-Za-z_-][\w-]*)|([A-Za-z-]+)(?=\s*:)|(\s+)|(.)/g;
  let m;
  while ((m = re.exec(line))) {
    if (m[1]) out.push(['cm', m[1]]);
    else if (m[2]) out.push(['str', m[2]]);
    else if (m[3]) out.push(['num', m[3]]);
    else if (m[4]) out.push(['kw', m[4]]);
    else if (m[5]) out.push(['tag', m[5]]);
    else if (m[6]) out.push(['prop', m[6]]);
    else out.push(['', m[0]]);
  }
  return out;
}

// Split a line's tokens at decoration boundaries.
// decos: [{ s, e, cls }] (character offsets). Returns [{ text, tok, cls: [..] }]
export function decorate(tokens, decos) {
  if (!decos || !decos.length) return tokens.map(([tok, text]) => ({ text, tok, cls: null }));
  const out = [];
  let at = 0;
  for (const [tok, text] of tokens) {
    const end = at + text.length;
    const cuts = new Set([at, end]);
    for (const d of decos) {
      if (d.s > at && d.s < end) cuts.add(d.s);
      if (d.e > at && d.e < end) cuts.add(d.e);
    }
    const pts = [...cuts].sort((a, b) => a - b);
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const cls = decos.filter((d) => d.s <= a && d.e >= b).map((d) => d.cls);
      out.push({ text: text.slice(a - at, b - at), tok, cls: cls.length ? cls : null });
    }
    at = end;
  }
  return out;
}
