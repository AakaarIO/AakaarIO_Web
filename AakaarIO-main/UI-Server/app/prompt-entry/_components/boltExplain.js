// boltExplain.js — what (if anything) Bolt says about the thing under the
// pointer.
//
// explain(target, ctx) walks up from the hovered element and returns
// { id, text } for the innermost part of the page worth explaining, or null.
//
// Deliberately selective: only parts where a sentence actually helps are
// listed — self-explanatory things (logo, social links, the character count,
// profile, plain buttons) are left alone, and there is no generic fallback.
// Text depends on where you are: the send button reads differently for an
// empty, thin or detailed description; a template warns that it replaces
// what you've written; the mode you're already in isn't explained.
//
// `id` names the KIND of thing (plus the situation when that changes what's
// worth saying), so the caller can explain each kind once per visit.
//
// Parts are recognised by the page's own CSS-module classes and ARIA
// attributes (all components share prompt-entry.module.css), so nothing has
// to be tagged by hand.
//
// ctx: { styles, shortcut, hasPrompt, level, mode, template }

const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const noStop = (s) => clean(s).replace(/[.\s]+$/, '');
const textOf = (el, sel) => clean(el.querySelector(sel)?.textContent);

const NEXT_STEP = [
  'say who it’s for and the main thing it should do',
  'name the sections you want, like pricing or a contact form',
  'mention a style or colours',
];

// [id, match(el), text(el, ctx) → string | null]. Checked on each ancestor
// from the hovered element outwards; the first match decides (null = say
// nothing about it).
function rules(s) {
  const has = (el, cls) => !!cls && !!el.classList?.contains(cls);
  const aria = (el) => clean(el.getAttribute?.('aria-label'));
  return [
    // ── the description box ──
    ['describe', (el) => el.id === 'describe', (el, c) => (c.hasPrompt ? null : 'Start here — describe what you want in plain words: who it’s for, the pages, the feel.')],
    [
      'send',
      (el) => has(el, s.send),
      (el, c) => {
        if (!c.hasPrompt) return 'This starts your project — write a description first and it unlocks.';
        if (c.level < 2) return `Ready when you are — though a little more detail (${NEXT_STEP[c.level]}) gives a better result. ${c.shortcut} + Enter works too.`;
        return `All set — this plans your project and opens it in the Canvas editor. ${c.shortcut} + Enter works too.`;
      },
    ],
    ['meter', (el) => has(el, s.meter), (el, c) => (!c.hasPrompt ? null : c.level >= 3 ? 'The detail meter is full — plenty for a great result.' : `The detail meter — to fill it up, ${NEXT_STEP[c.level]}.`)],
    ['backend', (el) => aria(el) === 'What should the backend handle?', () => 'Pick what the backend should handle — an API, sign-in, payments and so on.'],
    [
      'mode',
      (el) => has(el, s.consoleTab),
      (el, c) => {
        if (el.getAttribute('aria-checked') === 'true') return null; // you're already here
        const what = noStop(el.getAttribute('title'));
        return `${clean(el.textContent)} — ${what ? `${what.charAt(0).toLowerCase()}${what.slice(1)}` : 'a different kind of project'}.${c.hasPrompt ? ' Your description stays.' : ''}`;
      },
    ],
    ['idea', (el) => has(el, s.chip), (el, c) => (c.hasPrompt ? `This replaces your description with the “${clean(el.textContent)}” example.` : 'Example ideas — click one to see how a good description reads.')],

    // ── templates and history ──
    [
      'template',
      (el) => has(el, s.tpl),
      (el, c) => {
        const name = textOf(el, `.${s.tplName}`);
        if (name === 'Start from scratch') return null;
        if (el.getAttribute('aria-pressed') === 'true') return null; // already using it
        if (c.hasPrompt && !c.template) return `Heads-up: picking “${name}” replaces what you’ve written.`;
        return `Templates fill in a full description you can edit — “${name}”: ${noStop(textOf(el, `.${s.tplDesc}`)).toLowerCase()}.`;
      },
    ],
    ['history', (el) => has(el, s.histMain), () => 'Something you described before — click to bring it back.'],

    // ── Blueprint.io ──
    ['canvas', (el) => has(el, s.bpCanvasBtn), (el) => (el.disabled ? 'Unlocks once your plan is ready — start the project first.' : 'Your plan is ready — this opens it in Canvas.io to design every screen.')],
    ['analyse', (el) => has(el, s.bpAnalyseBtn), () => 'Has the AI read your description and fill in the full plan.'],
    ['questions', (el) => has(el, s.dcCard), () => 'A few quick questions that sharpen the plan — answer the ones you care about.'],
    ['tech', (el) => has(el, s.bpTech), (el) => (clean(el.getAttribute('title')) ? `In the tech stack: ${noStop(el.getAttribute('title'))}.` : null)],
    ['ptype', (el) => has(el, s.bpType), () => 'The kind of product I think you’re building — it shapes the pages, data and tech in the plan.'],
    ['details', (el) => has(el, s.bpDetails) || has(el, s.bpDetailsGroup), () => 'The technical plan — pages, data, API routes and database tables.'],
    ['blueprint', (el) => aria(el) === 'Blueprint.io', (el, c) => (c.hasPrompt ? 'Blueprint.io — the live plan of what I’ll build. It updates as you write.' : 'Blueprint.io — once you start writing, the plan of what I’ll build appears here.')],

    // ── header ──
    ['pages', (el) => has(el, s.pillLink) && el.getAttribute('aria-current') !== 'page', (el) => ({ Templates: 'Templates — browse ready-made starting points.', Gallery: 'Gallery — see what others have built.' })[clean(el.textContent)] || null],
  ];
}

export function explain(target, ctx) {
  const list = rules(ctx.styles);
  let el = target instanceof Element ? target : null;
  for (let depth = 0; el && el !== document.body && depth < 8; depth += 1, el = el.parentElement) {
    for (const [id, match, text] of list) {
      if (!match(el)) continue;
      const t = text(el, ctx);
      return t ? { id: `${id}:${situation(id, ctx, el)}`, text: clean(t).replace(/\.{2,}$/, '.') } : null;
    }
  }
  return null;
}

// What changes the advice for a kind of thing — explaining it again only
// makes sense when this changes (e.g. the send button once you've written).
function situation(id, c, el) {
  if (id === 'send') return !c.hasPrompt ? 'empty' : c.level < 2 ? 'thin' : 'ready';
  if (id === 'meter') return c.level >= 3 ? 'full' : 'filling';
  if (id === 'template' || id === 'idea' || id === 'blueprint') return c.hasPrompt ? 'written' : 'empty';
  if (id === 'canvas') return el.disabled ? 'locked' : 'ready';
  if (id === 'mode' || id === 'pages') return clean(el.textContent); // each tab / link means something different
  return 'any';
}
