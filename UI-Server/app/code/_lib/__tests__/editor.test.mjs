// Regression tests for review-findings-2026-10-05 bugs #2, #3, #5 (and #4's filter).
// Run: npm run test:code
import assert from 'node:assert/strict';
import test from 'node:test';

import { expand, keyEdit, lineRange, replaceInText } from '../editor.js';
import { globToRe, includeFilter } from '../glob.js';

test('#2 lineRange at offset 0 with a leading blank line', () => {
  const text = '\nfoo\nbar';
  assert.deepEqual(lineRange(text, 0, 0), { a: 0, b: 0 });
  assert.deepEqual(lineRange(text, 1, 1), { a: 1, b: 4 });
});

test('#2 Enter at offset 0 keeps the (empty) indent', () => {
  const edit = keyEdit({ key: 'Enter', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false }, '\n  foo', 0, 0);
  assert.equal(edit.insert, '\n');
});

test('#3 expand keeps unmatched groups in place', () => {
  const out = 'b'.replace(/(a)?(b)/, (...args) => expand('[$1|$2]', args));
  assert.equal(out, '[|b]');
});

test('#3 expand handles the named-groups argument', () => {
  const out = 'xy'.replace(/(?<one>x)(y)/, (...args) => expand('$2$1', args));
  assert.equal(out, 'yx');
});

test('#3 regex Replace All uses expand correctly end to end', () => {
  const { text, count } = replaceInText('b ab', '(a)?(b)', '[$1|$2]', { regex: true });
  assert.equal(count, 2);
  assert.equal(text, '[|b] [a|b]');
});

test('#5 globs are anchored: *.ts does not match page.tsx', () => {
  const keep = includeFilter('*.ts');
  assert.equal(keep('app/page.tsx'), false);
  assert.equal(keep('app/page.ts'), true);
  assert.equal(globToRe('*.ts').test('page.tsx'), false);
});

test('#5 path globs match the full path', () => {
  const keep = includeFilter('server/**/*.ts');
  assert.equal(keep('server/routes/a.ts'), true);
  assert.equal(keep('app/a.ts'), false);
});

test('#4 plain fragments still filter by substring', () => {
  assert.equal(includeFilter('route')('server/routes/a.ts'), true);
  assert.equal(includeFilter('')('anything'), true);
});
