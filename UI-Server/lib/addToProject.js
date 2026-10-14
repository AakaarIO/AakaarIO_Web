'use client';

// lib/addToProject.js — put a Gallery component into the Build project's code.
//
// The generated code lives in the project context (lib/project.js) under
// `code.contents` ({ path: text }); the Code workspace restores it from there.
// checkAdd() looks before anything is written:
//   • is there generated code at all?
//   • framework: the project's package.json must depend on react (and
//     Tailwind for components styled with it)
//   • dependencies the component needs that package.json doesn't have
//   • a file already at the target path (never overwritten silently)
// applyAdd() then writes only what was confirmed. Existing files are kept
// unless the user chose to replace that one file.

import { loadProject, saveProject } from './project';

const NEEDS = { React: ['react', 'react-dom'], 'Tailwind CSS': ['tailwindcss'] };
const VERSIONS = { react: '^19.0.0', 'react-dom': '^19.0.0', tailwindcss: '^4.0.0' };

function readPackage(contents) {
  try {
    return JSON.parse(contents['package.json'] || '');
  } catch {
    return null;
  }
}

function freePath(path, contents) {
  const dot = path.lastIndexOf('.');
  const [base, ext] = dot > 0 ? [path.slice(0, dot), path.slice(dot)] : [path, ''];
  for (let n = 2; n < 100; n += 1) if (!(`${base}${n}${ext}` in contents)) return `${base}${n}${ext}`;
  return `${base}-${Date.now().toString(36)}${ext}`;
}

/** What adding `asset` (detail, with source) would do — or why it can't. */
export function checkAdd(asset) {
  const project = loadProject();
  const contents = project?.code?.generated ? project.code.contents || {} : null;
  if (!contents) {
    return { ok: false, reason: 'NO_CODE', message: 'There’s no generated code in this tab yet. Build a project and open it in Code first — then add components to it.' };
  }
  if (!asset?.source || !asset.file_name) return { ok: false, reason: 'NOT_CODE', message: 'This asset isn’t a code component, so it can’t be added to a codebase.' };
  const pkg = readPackage(contents);
  if (!pkg) return { ok: false, reason: 'NO_PACKAGE', message: 'The project has no readable package.json, so its framework can’t be checked.' };
  const have = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
  if ((asset.frameworks || []).includes('React') && !have.react) {
    return { ok: false, reason: 'FRAMEWORK', message: `“${project.plan?.name || 'This project'}” isn’t a React project, and this component is React. Nothing was added.` };
  }
  const wanted = new Set([...(asset.dependencies || []), ...(asset.frameworks || []).flatMap((f) => NEEDS[f] || [])]);
  const missing = [...wanted].filter((d) => !have[d]);
  const conflict = asset.file_name in contents;
  return {
    ok: true,
    project: project.plan?.name || project.prompt?.slice(0, 40) || 'your project',
    path: asset.file_name,
    conflict,
    samePath: conflict && contents[asset.file_name] === asset.source,
    altPath: conflict ? freePath(asset.file_name, contents) : null,
    missing,
  };
}

/**
 * Write the component. `mode`: 'rename' (keep the existing file, add as a new
 * name), 'replace' (overwrite that one file) or 'add' (no conflict).
 * `addDeps`: also add the missing dependencies to package.json.
 */
export function applyAdd(asset, { mode = 'add', addDeps = false } = {}) {
  const check = checkAdd(asset);
  if (!check.ok) return check;
  const project = loadProject();
  const contents = { ...project.code.contents };
  const path = check.conflict && mode !== 'replace' ? check.altPath : check.path;
  const header = `// ${path} — from the AakaarIO Gallery: ${asset.name} (v${asset.version || 1}, ${asset.license || 'AakaarIO original'})\n`;
  contents[path] = header + asset.source.replace(/^\/\/[^\n]*\n/, (line) => (line.includes(asset.file_name) ? '' : line));
  let addedDeps = [];
  if (addDeps && check.missing.length) {
    const pkg = readPackage(contents);
    const devOnly = new Set(['tailwindcss']);
    for (const d of check.missing) {
      const bucket = devOnly.has(d) ? 'devDependencies' : 'dependencies';
      pkg[bucket] = { ...(pkg[bucket] || {}), [d]: VERSIONS[d] || 'latest' };
    }
    contents['package.json'] = JSON.stringify(pkg, null, 2);
    addedDeps = check.missing;
  }
  saveProject({ code: { ...project.code, contents, updatedAt: Date.now() } });
  return { ok: true, path, addedDeps, replaced: check.conflict && mode === 'replace' };
}
