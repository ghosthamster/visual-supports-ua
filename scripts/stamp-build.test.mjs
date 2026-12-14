import assert from 'node:assert/strict';
import { test } from 'node:test';
import { detectCommit, kyivDate, shortSha } from './stamp-build.mjs';

test('kyivDate uses the Kyiv calendar day', () => {
  assert.equal(kyivDate(new Date('2026-12-13T22:30:00Z')), '2026-12-14');
  assert.equal(kyivDate(new Date('2026-12-13T12:00:00Z')), '2026-12-13');
});

test('shortSha accepts hex SHAs only', () => {
  assert.equal(shortSha('5E63940abcdef1234\n'), '5e63940');
  assert.equal(shortSha('not a sha'), null);
  assert.equal(shortSha(undefined), null);
});

test('builds without Git use a valid CI commit or omit the SHA', () => {
  const noGit = { PATH: '', GITHUB_SHA: '123456789abcdef' };
  assert.equal(detectCommit(noGit), '1234567');
  assert.equal(detectCommit({ ...noGit, CF_PAGES_COMMIT_SHA: '' }), '1234567');
  assert.equal(detectCommit({ ...noGit, CF_PAGES_COMMIT_SHA: 'abcdef056' }), 'abcdef0');
  assert.equal(detectCommit({ PATH: '' }), null);
});
