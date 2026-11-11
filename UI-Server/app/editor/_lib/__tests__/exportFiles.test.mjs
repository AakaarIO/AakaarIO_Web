// Export escaping regression test (security review T6-3 and Sham's review).
// Run from UI-Server:  node --test app/editor/_lib/__tests__/exportFiles.test.mjs
//
// The export files import each other without ".js", which plain Node cannot
// load, so the test copies them to a temp folder with the endings added.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const lib = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'export-test-'));
for (const f of ['exportFiles.js', 'elementStyle.js', 'effects.js']) {
  const src = fs.readFileSync(path.join(lib, f), 'utf8').replace(/from '(\.\/[A-Za-z]+)(\.js)?'/g, "from '$1.mjs'");
  fs.writeFileSync(path.join(tmp, f.replace('.js', '.mjs')), src);
}
const { generateExportFiles } = await import(pathToFileURL(path.join(tmp, 'exportFiles.mjs')).href);

const box = { x: 0, y: 0, width: 5, height: 5 };
const make = (el, tokens = '') => {
  const files = generateExportFiles([{ id: 'c', type: 'container', x: 0, y: 0, width: 800, height: 600, style: 'bg-black' }, { id: 'e', ...box, ...el }], tokens);
  return { html: files['index.html'], jsx: files['GeneratedComponent.jsx'] };
};

test('text is escaped in HTML and JSX', () => {
  const { html, jsx } = make({ type: 'text', content: '<img src=x onerror=alert(1)>' });
  assert.ok(!html.includes('<img src=x') && !jsx.includes('<img src=x'));
});

test('a style value cannot break out of style="..." (HTML)', () => {
  const { html } = make({ type: 'text', content: 'a', css: { color: 'red;" onmouseover="alert(document.cookie)' } });
  assert.ok(!/style="[^"]*" onmouseover/.test(html));
});

test('a style property name cannot inject anything', () => {
  const { html, jsx } = make({ type: 'text', content: 'a', css: { 'x" onclick="a': '1' } });
  assert.ok(!html.includes('onclick=') && !jsx.includes('onclick='));
});

test('backslashes and quotes in JSX style values stay inside the string', () => {
  const { jsx } = make({ type: 'text', content: 'a', css: { fontFamily: "a\\'+alert(1)+'" } });
  assert.ok(jsx.includes('fontFamily: "a\\\\\'+alert(1)+\'"'));
});

test('a logo class value cannot become live code in the JSX', () => {
  const { jsx } = make({ type: 'logo', content: 'L', style: '" onClick={() => alert("logo")} x="' });
  assert.ok(!/className="[^"]*" onClick/.test(jsx));
  assert.ok(!jsx.includes('{() =>'));
});

test('image sources: only http(s) and base64 images', () => {
  assert.ok(!make({ type: 'image', content: 'javascript:alert(1)' }).html.includes('javascript:'));
  assert.ok(make({ type: 'image', content: 'https://ok.example/a.png' }).html.includes('src="https://ok.example/a.png"'));
  assert.ok(make({ type: 'image', content: 'data:image/png;base64,AAAA' }).html.includes('data:image/png;base64,AAAA'));
});

test('colour variables cannot close the <style> tag', () => {
  const { html } = make({ type: 'text', content: 'a' }, ':root{--a:red}</style><script>alert(1)</script>');
  assert.ok(!html.includes('<script>alert'));
});

test('sizes that are not numbers become 0', () => {
  const { html } = make({ type: 'text', content: 'a', width: '1px;background:url(x)' });
  assert.ok(!html.includes('url(x)'));
});
