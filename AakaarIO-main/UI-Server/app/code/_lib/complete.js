// Autocomplete for the editor: snippets, keywords and the words used across
// the project, ranked by how well they match what's been typed.

export const SNIPPETS = {
  ts: [
    { label: 'rfc', detail: 'React function component', body: 'export function Component() {\n  return (\n    <div>$0</div>\n  );\n}\n' },
    { label: 'useState', detail: 'State hook', body: 'const [value, setValue] = useState($0);' },
    { label: 'useEffect', detail: 'Effect hook', body: 'useEffect(() => {\n  $0\n}, []);' },
    { label: 'imp', detail: 'import { } from', body: 'import { $0 } from "";' },
    { label: 'afn', detail: 'async function', body: 'async function name() {\n  $0\n}' },
    { label: 'try', detail: 'try / catch', body: 'try {\n  $0\n} catch (err) {\n  throw err;\n}' },
    { label: 'iface', detail: 'interface', body: 'interface Name {\n  $0\n}' },
    { label: 'fori', detail: 'for loop', body: 'for (let i = 0; i < $0; i++) {\n  \n}' },
    { label: 'log', detail: 'console.log', body: 'console.log($0);' },
    { label: 'route', detail: 'API route handler', body: 'export const handler = route.get("/api/$0", async (ctx) => {\n  await ctx.auth.require();\n  return {};\n});' },
    { label: 'desc', detail: 'vitest describe / it', body: 'describe("$0", () => {\n  it("works", async () => {\n    \n  });\n});' },
  ],
  prisma: [
    { label: 'model', detail: 'Prisma model', body: 'model $0 {\n  id        String   @id @default(uuid())\n  createdAt DateTime @default(now())\n  updatedAt DateTime @updatedAt\n}' },
  ],
};
SNIPPETS.js = SNIPPETS.ts;

const TS_WORDS = 'const let var function return if else for while switch case break continue try catch finally throw new class interface type extends implements import export from default async await typeof instanceof null undefined true false void enum as satisfies readonly public private static console Promise Array Object JSON Math Date Map Set string number boolean unknown'.split(' ');
const KEYWORDS = {
  ts: TS_WORDS,
  js: TS_WORDS,
  prisma: ['model', 'enum', 'generator', 'datasource', 'String', 'Int', 'Float', 'Boolean', 'DateTime', 'Json', 'BigInt', 'Bytes', 'Decimal', '@id', '@default', '@unique', '@relation', '@updatedAt', 'uuid()', 'now()', 'autoincrement()'],
};

export const COMPLETION_LANGS = new Set(['ts', 'js', 'prisma']);

// Identifiers in a piece of text (for the project-wide word list).
export function identifiersOf(text) {
  const out = new Set();
  const re = /[A-Za-z_$][\w$]{2,}/g;
  let m;
  while ((m = re.exec(text)) && out.size < 500) out.add(m[0]);
  return out;
}

// Suggestions for `prefix`; `words` is every identifier in the project.
export function completionsFor(prefix, lang, words, limit = 8) {
  if (!COMPLETION_LANGS.has(lang) || !prefix) return [];
  const p = prefix.toLowerCase();
  const out = [];
  const seen = new Set();
  const add = (item, rank) => {
    const key = `${item.kind}:${item.label}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push({ ...item, rank });
    }
  };
  for (const s of SNIPPETS[lang] || []) if (s.label.toLowerCase().startsWith(p)) add({ ...s, kind: 'snippet' }, 0);
  for (const k of KEYWORDS[lang] || []) if (k.toLowerCase().startsWith(p) && k !== prefix && !seen.has(`snippet:${k}`)) add({ label: k, kind: 'keyword', detail: 'keyword' }, 1);
  if (lang !== 'prisma') {
    for (const w of words) {
      if (w === prefix || seen.has(`keyword:${w}`)) continue;
      if (w.toLowerCase().startsWith(p)) add({ label: w, kind: 'word', detail: 'in project' }, 2);
    }
    if (p.length >= 3) for (const w of words) if (w !== prefix && w.toLowerCase().includes(p) && !seen.has(`word:${w}`)) add({ label: w, kind: 'word', detail: 'in project' }, 3);
  }
  return out.sort((a, b) => a.rank - b.rank || a.label.length - b.label.length || a.label.localeCompare(b.label)).slice(0, limit);
}
