// The pictograms named in src/app/core/bundled-pictures.ts are exactly the files that ship, they are
// real PNGs, and the service worker stores them with the app.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

const source = readFileSync('src/app/core/bundled-pictures.ts', 'utf8');
const named = source.match(/new Set\(\[([^\]]+)\]\)/)[1].match(/\d+/g);
const files = readdirSync('public/pictograms').filter((file) => file !== 'LICENSE.txt');

test('every named pictogram ships, and no other', () => {
  assert.deepEqual(files.sort(), named.map((id) => `${id}.png`).sort());
});

test('they are PNG files, and all of them stay small', () => {
  const images = files.map((file) => readFileSync(`public/pictograms/${file}`));
  for (const image of images) assert.equal(image.subarray(1, 4).toString(), 'PNG');
  const bytes = images.reduce((sum, image) => sum + image.length, 0);
  assert.ok(bytes < 250_000, `${bytes} bytes are downloaded with the app`);
});

test('the service worker stores them at once', () => {
  const { assetGroups } = JSON.parse(readFileSync('ngsw-config.json', 'utf8'));
  const group = assetGroups.find(({ resources }) => resources.files.includes('/pictograms/*.png'));
  assert.equal(group.installMode, 'prefetch');
});
