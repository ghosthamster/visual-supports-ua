import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildInfoSource, kyivDate, shortSha } from './stamp-build.mjs';

test('kyivDate uses the Kyiv calendar day', () => {
  assert.equal(kyivDate(new Date('2026-12-13T22:30:00Z')), '2026-12-14');
  assert.equal(kyivDate(new Date('2026-12-13T12:00:00Z')), '2026-12-13');
});

test('shortSha accepts hex SHAs only', () => {
  assert.equal(shortSha('5E63940abcdef1234\n'), '5e63940');
  assert.equal(shortSha('not a sha'), null);
  assert.equal(shortSha(undefined), null);
});

test('buildInfoSource emits both constants', () => {
  const src = buildInfoSource('2026-12-14', '5e63940');
  assert.match(src, /BUILD_DATE: string \| null = "2026-12-14"/);
  assert.match(src, /BUILD_COMMIT: string \| null = "5e63940"/);
  assert.match(buildInfoSource('2026-12-14', null), /BUILD_COMMIT: string \| null = null/);
});
