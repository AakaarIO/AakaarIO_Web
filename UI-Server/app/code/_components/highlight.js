// Small, dependency-free highlighter for the files the agents write:
// TS/TSX/JS, JSON, Prisma, Markdown and .env. Returns [className, text]
// tokens per line; class names map to CSS module classes (kw, str, tag,
// cm, num, key, type).

const KEYWORDS = new Set([
  'import', 'from', 'export', 'default', 'async', 'function', 'const', 'let', 'await', 'return', 'if', 'else',
  'new', 'true', 'false', 'null', 'undefined', 'describe', 'it', 'expect', 'model', 'generator', 'datasource',
]);
const TYPES = new Set(['String', 'Int', 'Float', 'Boolean', 'DateTime', 'Json']);

export function languageOf(path) {
  if (/\.json$/.test(path)) return 'json';
  if (/\.prisma$/.test(path)) return 'prisma';
  if (/\.md$/.test(path)) return 'md';
  if (/\.env/.test(path)) return 'env';
  return 'ts';
}

export function highlightLine(line, lang) {
  if (lang === 'md') {
    if (/^#/.test(line)) return [['tag', line]];
    if (/^>/.test(line)) return [['cm', line]];
    if (/^```/.test(line)) return [['cm', line]];
    return [['', line]];
  }
  if (lang === 'env') {
    const i = line.indexOf('=');
    if (line.trim().startsWith('#')) return [['cm', line]];
    return i < 0 ? [['', line]] : [['key', line.slice(0, i)], ['', '='], ['str', line.slice(i + 1)]];
  }
  if (/^\s*\/\//.test(line)) return [['cm', line]];

  const out = [];
  const re = /("(?:[^"\\]|\\.)*")|(\/\/.*$)|(\b\d+(?:\.\d+)?\b)|(@\w+(?:\.\w+)?)|(<\/?[A-Z][A-Za-z.]*)|(\b[A-Za-z_$][\w$]*\b)|([^"\w<@/]+|[<@/])/g;
  let m;
  let prev = '';
  while ((m = re.exec(line))) {
    if (m[1]) {
      // JSON keys read as keys, not strings.
      const isKey = lang === 'json' && /^\s*:/.test(line.slice(re.lastIndex));
      out.push([isKey ? 'key' : 'str', m[1]]);
    } else if (m[2]) out.push(['cm', m[2]]);
    else if (m[3]) out.push(['num', m[3]]);
    else if (m[4]) out.push(['kw', m[4]]);
    else if (m[5]) out.push(['tag', m[5]]);
    else if (m[6]) {
      const w = m[6];
      out.push([KEYWORDS.has(w) ? 'kw' : TYPES.has(w) ? 'type' : prev === 'model' ? 'tag' : '', w]);
      prev = w;
      continue;
    } else out.push(['', m[7]]);
    if (!/^\s+$/.test(m[0])) prev = m[0];
  }
  return out;
}
