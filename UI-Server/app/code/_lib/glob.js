// Search "files to include" filter. Pure, so it is unit-tested in Node.

import { baseName } from './editor.js';

// Glob for "files to include". Anchored (review bug #5: *.ts used to match
// page.tsx); a pattern without '/' matches the file name, otherwise the path.
export const globToRe = (g) => {
  try {
    const body = g.trim().replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*/g, '§').replace(/\*/g, '[^/]*').replace(/§/g, '.*').replace(/\?/g, '[^/]');
    return new RegExp(`^${body}$`, 'i');
  } catch {
    return null;
  }
};

export function includeFilter(include) {
  const raw = include.trim();
  if (!raw) return () => true;
  if (!raw.includes('*') && !raw.includes('?')) return (p) => p.toLowerCase().includes(raw.toLowerCase());
  const re = globToRe(raw);
  if (!re) return () => false;
  return raw.includes('/') ? (p) => re.test(p) : (p) => re.test(baseName(p));
}
