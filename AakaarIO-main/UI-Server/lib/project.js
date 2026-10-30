// lib/project.js
//
// The one project context that travels through the whole workflow:
//
//   Landing prompt → Build.io → Blueprint.io (questions → analysis → plan)
//     → Canvas.io (visual design) → Code
//
// Each stage reads what the earlier stages decided and adds its own part,
// so no stage starts from nothing. Stored with the nav-state helpers
// (sessionStorage, scoped to the tab, survives a refresh).
//
// Shape:
//   {
//     prompt, mode, template, niche,            // what was asked
//     productType, features: [id], answers: [], // Blueprint discovery
//     plan,                                     // Blueprint final plan (lib: prompt-entry/_components/plan.js)
//     canvas: { elements, screens, updatedAt }, // Canvas.io final state
//     stage: 'prompt' | 'blueprint' | 'plan' | 'canvas' | 'code',
//     updatedAt,
//   }

import { clearNavState, readNavState, setNavState } from './navState';

const KEY = 'project';

export const STAGES = ['prompt', 'blueprint', 'plan', 'canvas', 'code'];

export function loadProject() {
  return readNavState(KEY, null);
}

export function saveProject(patch) {
  const next = { ...(loadProject() || {}), ...patch, updatedAt: Date.now() };
  setNavState(KEY, next);
  return next;
}

// A new prompt starts a new project; nothing from the last one carries over.
export function startProject(prompt, extra = {}) {
  clearNavState(KEY);
  return saveProject({ prompt, stage: 'prompt', ...extra });
}

// A stable id for real-time collaboration (Canvas.io's WebSocket presence
// room and server-persisted canvas) — separate from the slug, which is
// derived from the name and can repeat across projects. Assigned once and
// kept for the life of the project; older projects get one lazily the
// first time it's needed.
export function ensureProjectId() {
  const existing = loadProject()?.id;
  if (existing) return existing;
  const id = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `p-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  saveProject({ id });
  return id;
}

// Short project slug for paths and breadcrumbs: "CRM dashboard" → "crm-dashboard".
export function projectSlug(name) {
  return (
    String(name || 'my-app')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32) || 'my-app'
  );
}
