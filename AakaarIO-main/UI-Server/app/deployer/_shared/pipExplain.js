// pipExplain.js — what (if anything) Pip says about the thing under the
// pointer on Deployer.io. Same contract as the builder's boltExplain.js:
//
// explain(target, ctx) walks up from the hovered element and returns
// { id, text } for the innermost part worth explaining, or null.
//
// Selective on purpose: only parts where a sentence helps; the option you've
// already picked isn't explained, and the advice changes with the situation
// (a locked Deploy button reads differently from a ready one). `id` names the
// KIND of thing (+ situation) so the caller explains each kind once per visit.
//
// Parts are recognised by the page's own CSS-module classes (ctx.s = Deployer
// styles, ctx.pe = Build.io styles, ctx.d = domains panel styles) and ARIA.
//
// ctx: { s, pe, d, env, hasFiles, analysisOk }

const clean = (str) => String(str || '').replace(/\s+/g, ' ').trim();

const SOURCES = {
  'Canvas design': 'Deploys the page you designed in Canvas.io — I turn it into HTML and CSS.',
  'Code workspace': 'Deploys the files Code generated for this project.',
  'Upload folder': 'Deploy any folder from your computer — plain HTML, or a site you’ve already built.',
};
const ENVS = {
  Preview: 'Preview — a private test link. Safe to try anything here.',
  Staging: 'Staging — a second copy to test before it goes public.',
  Production: 'Production — the address your visitors see. I’ll ask you to confirm before publishing.',
};

function rules({ s, pe, d }) {
  const has = (el, cls) => !!cls && !!el.classList?.contains(cls);
  const aria = (el) => clean(el.getAttribute?.('aria-label'));
  return [
    // ── the deploy box ──
    ['source', (el) => has(el, pe?.consoleTab), (el) => (el.getAttribute('aria-checked') === 'true' ? null : SOURCES[clean(el.textContent)] || null)],
    ['env', (el) => has(el, s?.envOption), (el) => (el.getAttribute('aria-checked') === 'true' ? null : ENVS[clean(el.textContent)] || null)],
    [
      'deploy',
      (el) => has(el, s?.deployBtn) || has(el, s?.deployProd),
      (el, c) => {
        if (el.disabled) return c.hasFiles ? 'Unlocks once your files pass my check above.' : 'Pick something to deploy first — a design, the code, or a folder.';
        return 'Builds, checks and publishes your site. The current live version stays one click away. Ctrl + Enter works too.';
      },
    ],
    ['name', (el) => has(el, s?.nameField), () => 'Your project’s name — it becomes part of its web address.'],
    ['drop', (el) => has(el, s?.dropZone), () => 'Drop a folder here. I leave out node_modules and .env files (secrets) automatically.'],
    ['check', (el) => has(el, s?.analysis), () => 'My pre-flight check: what kind of site this is, and anything that would stop it going live.'],

    // ── projects ──
    ['import', (el) => aria(el) === 'Import a project', () => 'Bring in a project from outside — a folder, a .zip, or a public GitHub repo.'],
    ['new', (el) => aria(el) === 'New project', () => 'Start a new, empty project — then choose what to deploy.'],
    ['project', (el) => has(el, s?.projectItem), (el) => (el.getAttribute('aria-current') === 'true' ? null : 'Switch to this project. The three dots show what’s live in Preview, Staging and Production.')],
    ['envrow', (el) => has(el, s?.envRow), () => 'What’s live in this environment right now — open it from here.'],
    ['history', (el) => has(el, s?.historyItem), () => 'A past release. Open its exact version, or roll back to make it live again.'],

    // ── custom domains ──
    [
      'domtab',
      (el) => el.getAttribute?.('role') === 'tab' && !!el.closest?.(`.${d?.panel}`),
      (el) => {
        if (el.getAttribute('aria-selected') === 'true') return null;
        return clean(el.textContent).startsWith('Find')
          ? 'Search a name, compare registrars side by side, then buy at the one you like.'
          : 'Connect a domain you own — I’ll show the exact DNS records to add.';
      },
    ],
    ['records', (el) => has(el, d?.records), () => 'Copy these into your domain’s DNS settings. The TXT proves it’s yours; the other one sends visitors here.'],
    ['domain', (el) => has(el, d?.steps), () => 'How far the connection is. I re-check the DNS every 30 seconds while you wait.'],
    ['compare', (el) => has(el, d?.compareTable), () => 'Green prices are live from the registrar; ✓ marks extras included for free.'],
    ['buy', (el) => has(el, d?.buy), () => 'Opens that registrar’s checkout for this exact domain — the price there is final.'],
  ];
}

function situation(id, c, el) {
  if (id === 'deploy') return el.disabled ? (c.hasFiles ? 'locked' : 'empty') : 'ready';
  if (id === 'source' || id === 'env' || id === 'domtab') return clean(el.textContent);
  return 'any';
}

export function explain(target, ctx) {
  const list = rules(ctx);
  let el = target instanceof Element ? target : null;
  for (let depth = 0; el && el !== document.body && depth < 8; depth += 1, el = el.parentElement) {
    for (const [id, match, text] of list) {
      if (!match(el)) continue;
      const t = text(el, ctx);
      return t ? { id: `${id}:${situation(id, ctx, el)}`, text: clean(t) } : null;
    }
  }
  return null;
}
