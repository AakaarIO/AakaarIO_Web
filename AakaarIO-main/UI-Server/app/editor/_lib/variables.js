// Colour variables (design tokens) with modes. A variable is used as
// `var(--cv-<id>)` in an element's css; the editor root defines the
// custom properties for the current mode, so switching mode restyles
// everything that uses them — on the canvas, in thumbnails and previews.

export const varName = (id) => `--cv-${id}`;
export const varRef = (id) => `var(${varName(id)})`;

// "var(--cv-abc)" → "abc"
export function variableIdOf(value) {
  const m = /^var\(--cv-([\w-]+)\)$/.exec(String(value || '').trim());
  return m ? m[1] : null;
}

export function variableStyle(variables, mode) {
  const style = {};
  for (const [id, v] of Object.entries(variables || {})) {
    const values = v.values || {};
    style[varName(id)] = values[mode] ?? values.Light ?? Object.values(values)[0] ?? 'transparent';
  }
  return style;
}

// tokens.css for export: one block per mode.
export function variablesCss(variables, modes = ['Light', 'Dark']) {
  const entries = Object.entries(variables || {});
  if (!entries.length) return '';
  return modes
    .map((mode, i) => {
      const sel = i === 0 ? ':root' : `[data-mode="${mode}"]`;
      const lines = entries.map(([id, v]) => `  ${varName(id)}: ${(v.values || {})[mode] ?? (v.values || {}).Light}; /* ${v.name} */`);
      return `${sel} {\n${lines.join('\n')}\n}`;
    })
    .join('\n\n');
}
