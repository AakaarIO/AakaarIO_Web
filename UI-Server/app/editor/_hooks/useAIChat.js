// Arix, the canvas's frontend agent — the chat orchestrator.
//
// One request to the API server (/api/v1/app/design/arix), which calls the
// OpenRouter model server-side (the key never reaches the browser) and
// returns validated work:
//
//   { message,
//     elements: [{ id, ...changes }], add: [...], remove: [id],   // direct edits
//     page: { sections, accent },                                // a whole page
//     actions: [{ tool, args }] }                               // editor tools
//
// They're applied in that order — edits, then the page, then the tools (run
// through the editor's real actions, see arix/arixTools.js). Arix's reply
// lists what he did and records how many undo steps it took, so the chat's
// Undo button reverses exactly his change.
//
// A built page follows Arix's design direction (fonts, radius, motion — see
// buildPage) and is then design-checked (_lib/designQA.js): safe fixes are
// applied straight away and the rest is reported. The check reads the design
// data, not rendered pixels, and the chat says so.
//
// Signed out (no token, or the server rejects it): Arix says so in the chat
// with a Sign-in button instead of pulling the user off the canvas.

import { apiUrl } from '@/lib/api';
import { forAIContext } from '../_lib/elementStyle';
import { newId, materialize } from '../_lib/insert';
import { templateCatalog, buildPage, usableAccent, accessibleAccent } from '../_lib/templates';
import { loadFontsFor } from '../_lib/fonts';
import { checkDesign, applyDesignFixes, summarize } from '../_lib/designQA';
import { runTools, kitCatalog } from '../_components/studio/arix/arixTools';

const ARIX_PATH = '/api/v1/app/design/arix';
const HISTORY_TURNS = 8;

// Mirrors the server's page-intent check (app/core/frontend_gen/arix_page.py);
// used to show the Research → Plan → Build progress while a page is built.
export const PAGE_INTENT = /\b(?:create|build|design|generate|craft|(?:make|need|want|give)\s+(?:me\s+)?(?:a|an|my|new|our))\b.{0,60}\b(?:landing\s*page|web\s*site|website|home\s*page|homepage|web\s*page|webpage|site)\b/is;

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

// Apply direct edits: updates merged by id (css merged, not replaced),
// removals (with everything inside a removed container), and additions.
function applyEdits(prev, { updates, adds, removes }) {
  const byId = new Map(updates.map((u) => [u.id, u]));
  const gone = new Set(removes);
  let grew = true;
  while (grew) {
    grew = false;
    for (const el of prev) {
      if (el.parentId && gone.has(el.parentId) && !gone.has(el.id)) {
        gone.add(el.id);
        grew = true;
      }
    }
  }
  const next = prev
    .filter((el) => !gone.has(el.id))
    .map((el) => {
      const u = byId.get(el.id);
      if (!u) return el;
      const { id: _id, css, ...rest } = u;
      return { ...el, ...rest, ...(css ? { css: { ...(el.css || {}), ...css } } : {}) };
    });
  const created = adds.map((a) => ({ style: '', content: '', css: {}, ...a, id: newId(a.type || 'el'), locked: false }));
  return [...next, ...created];
}

// Place a planned page to the right of everything already on the canvas.
// Returns the canvas plus the new elements.
function placePage(prev, parts) {
  const tops = prev.filter((el) => !el.parentId);
  const x0 = tops.length ? Math.max(...tops.map((el) => el.x + el.width)) + 240 : 0;
  const y0 = tops.length ? Math.min(...tops.map((el) => el.y)) : 0;
  const made = parts.flatMap((part) => materialize(part.item, { x: x0 + part.x, y: y0 + part.y }, { corner: true }).elements);
  return { next: [...prev, ...made], made };
}

// Design-check the new elements and apply the safe fixes.
// Returns { elements, qa: { summary, fixed, remaining: [message] } }.
function checkAndFix(all, made) {
  const issues = checkDesign(made, all);
  const { elements, fixed } = applyDesignFixes(all, issues);
  const ids = new Set(made.map((e) => e.id));
  const left = checkDesign(elements.filter((e) => ids.has(e.id)), elements);
  return { elements, qa: { found: issues.length, fixed, summary: summarize(left), remaining: left.map((i) => i.message).slice(0, 6) } };
}

// Project context for page builds: a compact summary of the Blueprint plan
// (if this canvas came from one) and the brand — only when the user set one,
// so Arix keeps it instead of inventing a new look.
function projectContext(a) {
  const plan = a?.plan;
  const out = {};
  if (plan && typeof plan === 'object') {
    const pick = {};
    for (const k of ['name', 'tagline', 'description', 'summary', 'audience', 'type', 'industry']) if (typeof plan[k] === 'string') pick[k] = plan[k].slice(0, 300);
    if (Array.isArray(plan.pages)) pick.pages = plan.pages.map((p) => (typeof p === 'string' ? p : p?.name)).filter(Boolean).slice(0, 12);
    if (Array.isArray(plan.features)) pick.features = plan.features.map((f) => (typeof f === 'string' ? f : f?.name || f?.title)).filter(Boolean).slice(0, 10);
    if (Object.keys(pick).length) out.plan = pick;
  }
  if (a?.brandIsCustom && a.brand) out.brand = { name: a.brand.logoText, colors: (a.brand.colors || []).slice(0, 4), fonts: a.brand.fonts };
  return out;
}

// A custom brand wins over the model's choices: its fonts and main colour.
// Then the accent is made accessible (deepened if white text on it would
// fail contrast), and the direction notes it.
function preparePage(page, a) {
  let out = page;
  if (a?.brandIsCustom && a.brand) {
    const { fonts = {}, colors = [] } = a.brand;
    const direction = { ...(page.direction || {}), fonts: { ...(page.direction?.fonts || {}), ...(fonts.heading ? { heading: fonts.heading } : {}), ...(fonts.body ? { body: fonts.body } : {}) }, brandKept: true };
    out = { ...page, accent: usableAccent(colors[0]) || page.accent, direction };
  }
  const accent = usableAccent(out.accent);
  const safe = accent && accessibleAccent(accent);
  if (safe && safe.toLowerCase() !== accent.toLowerCase()) {
    out = { ...out, accent: safe, direction: { ...(out.direction || {}), accentDeepened: { from: accent, to: safe } } };
  }
  return out;
}

export function useAIChat({ input, messages = [], setMessages, setInput, setIsTyping, elements, saveToHistory, setElements, actionsRef }) {
  const handleSendMessage = async () => {
    if (!input.trim()) return;

    const prompt = input;
    const history = messages.slice(-HISTORY_TURNS).map((m) => ({ role: m.role, content: m.content }));
    setMessages((prev) => [...prev, { role: 'user', content: prompt }]);
    setInput('');
    setIsTyping(PAGE_INTENT.test(prompt) ? 'page' : true);

    const reply = (content, extra) => setMessages((prev) => [...prev, { role: 'ai', content, ...extra }]);
    const signedOut = (content) => {
      setIsTyping(false);
      reply(content, { action: 'login' });
    };

    let token = null;
    try {
      token = localStorage.getItem('authToken');
    } catch {
      /* storage blocked */
    }
    if (!token) {
      signedOut('You’re not signed in yet — sign in (or create an account) so I can work on your design.');
      return;
    }

    const a = actionsRef?.current;
    const state = a
      ? {
          selection: a.selectedIds || [],
          pages: (a.pages || []).map((p) => p.name),
          activePage: (a.pages || []).find((p) => p.id === a.activePageId)?.name || '',
          mode: a.mode,
          theme: a.theme,
        }
      : {};

    try {
      const response = await fetch(apiUrl(ARIX_PATH), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ prompt, context: forAIContext(elements), history, state, catalog: templateCatalog(), kit: kitCatalog(), project: projectContext(a) }),
      });

      if (response.status === 401) {
        signedOut('Your sign-in isn’t valid on this server (it may have expired, or come from another server). Sign in again and I’ll pick up where we left off.');
        return;
      }
      if (response.status === 402) throw new Error('You are out of credits for AI edits. Upgrade or top up to keep going.');
      if (response.status === 429) throw new Error('That was a lot of requests in a minute — give me a moment and try again.');
      if (!response.ok) throw new Error(`HTTP ${response.status}`);

      const data = await response.json();
      const updates = Array.isArray(data.elements) ? data.elements : [];
      const adds = Array.isArray(data.add) ? data.add : [];
      const removes = Array.isArray(data.remove) ? data.remove : [];
      const actions = Array.isArray(data.actions) ? data.actions : [];
      const page = data.page ? preparePage(data.page, a) : null;
      const parts = page ? buildPage(page) : [];

      const before = actionsRef?.current?.historyLength ?? 0;
      const done = [];

      // 1. direct edits
      if (updates.length || adds.length || removes.length) {
        saveToHistory();
        setElements((prev) => applyEdits(prev, { updates, adds, removes }));
        const n = updates.length + adds.length + removes.length;
        done.push({ label: `Edited ${n} element${n === 1 ? '' : 's'}`, ok: true });
      }

      // 2. a whole page — built to the direction, then design-checked
      let qa = null;
      if (parts.length) {
        saveToHistory();
        setElements((prev) => {
          const { next, made } = placePage(prev, parts);
          loadFontsFor(made);
          const checked = checkAndFix(next, made);
          qa = checked.qa;
          return checked.elements;
        });
        done.push({ label: `Built ${parts.length} sections`, ok: true });
        await nextFrame();
        if (qa?.fixed) done.push({ label: `Design check: fixed ${qa.fixed} issue${qa.fixed === 1 ? '' : 's'}`, ok: true });
        actionsRef?.current?.fitToScreen();
      }

      // 3. editor tools, in order, through the live actions
      if (actions.length) {
        await nextFrame();
        done.push(...(await runTools(actions, () => actionsRef.current, { setElements, saveToHistory })));
      }

      await nextFrame();
      const undoSteps = Math.max(0, (actionsRef?.current?.historyLength ?? before) - before);

      setIsTyping(false);
      reply(data.message || "I've updated the design.", {
        ...(done.length ? { done, undoSteps } : {}),
        ...(page?.direction ? { direction: page.direction } : {}),
        ...(qa ? { qa } : {}),
      });
    } catch (error) {
      console.error('Arix request failed:', error);
      setIsTyping(false);
      reply(/credits|requests in a minute/.test(error?.message || '') ? error.message : 'I couldn’t reach the server — make sure the API server is running, then try again.');
    }
  };

  return { handleSendMessage };
}
