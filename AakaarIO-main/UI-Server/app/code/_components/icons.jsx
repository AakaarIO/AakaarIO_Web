'use client';

// File-type icons for the explorer, tabs, search and palette — one place so
// every list shows a file the same way (React atom for .tsx, braces for
// JSON, a cylinder for Prisma, the npm box for package.json …).

import { Atom, Braces, Database, File, FileCode2, FileText, Folder, FolderOpen, KeyRound, Package, Palette, Settings2 } from 'lucide-react';
import { baseName, extOf } from '../_lib/editor';

const KIND = {
  tsx: { Icon: Atom, color: '#61dafb' },
  jsx: { Icon: Atom, color: '#61dafb' },
  ts: { Icon: FileCode2, color: '#6aa9ff' },
  js: { Icon: FileCode2, color: '#f0db4f' },
  json: { Icon: Braces, color: '#e8c15a' },
  prisma: { Icon: Database, color: '#5fd0c5' },
  md: { Icon: FileText, color: '#9aa7ff' },
  css: { Icon: Palette, color: '#c586ff' },
  env: { Icon: KeyRound, color: '#7ddc9a' },
};

export function fileKind(path) {
  const base = baseName(path);
  if (base === 'package.json') return { Icon: Package, color: '#e0524b' };
  if (/^\.env/.test(base) || /\.env(\.|$)/.test(base)) return KIND.env;
  if (/config|\.context\.json$/.test(base)) return { Icon: Settings2, color: '#b7b7c2' };
  return KIND[extOf(path)] || { Icon: File, color: '#9a9aa5' };
}

export function FileIcon({ path, size = 15 }) {
  const { Icon, color } = fileKind(path);
  return <Icon size={size} style={{ color, flex: 'none' }} strokeWidth={1.8} aria-hidden="true" />;
}

export function FolderIcon({ open = false, size = 15 }) {
  const F = open ? FolderOpen : Folder;
  return <F size={size} style={{ color: 'var(--c-accent)', flex: 'none' }} fill="currentColor" fillOpacity={0.85} strokeWidth={1.4} aria-hidden="true" />;
}
