// A quiet button's label must keep >= 4.5:1 (>= 7:1 in the contrast theme) when it is pressed.
// The pressed tint is a translucent wash of the primary colour over whatever the button sits on,
// so the check mixes the real token values over each page background the app uses.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const themesScss = readFileSync(new URL('../src/styles/_themes.scss', import.meta.url), 'utf8');
const tokensScss = readFileSync(new URL('../src/styles/_tokens.scss', import.meta.url), 'utf8');

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const luminance = (c) => {
  const [r, g, b] = c.map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const over = (fg, pct, bg) => fg.map((v, i) => v * pct + bg[i] * (1 - pct));

function token(block, name) {
  const m = block.match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`));
  assert.ok(m, `${name} not found`);
  return rgb(m[1]);
}

function tintPercent(name) {
  const m = tokensScss.match(
    new RegExp(`${name}:\\s*color-mix\\(in srgb, var\\(--color-primary\\) (\\d+)%, transparent\\)`),
  );
  assert.ok(m, `${name} must be a primary wash over transparent`);
  return Number(m[1]) / 100;
}

const themes = ['day', 'night', 'calm', 'contrast'];

for (const theme of themes) {
  test(`quiet buttons: pressed label contrast in the ${theme} theme`, () => {
    const start = themesScss.indexOf(`@mixin theme-${theme}`);
    assert.ok(start >= 0);
    const next = themesScss.indexOf('@mixin', start + 1);
    const block = themesScss.slice(start, next < 0 ? undefined : next);
    const min = theme === 'contrast' ? 7 : 4.5;
    for (const state of ['--color-quiet-hover', '--color-quiet-active']) {
      const pct = tintPercent(state);
      for (const bgName of ['--color-bg', '--color-surface', '--color-surface-raised']) {
        const tint = over(token(block, '--color-primary'), pct, token(block, bgName));
        // A danger label is checked on the page and card backgrounds; a primary label on all three.
        const labels =
          bgName === '--color-surface-raised'
            ? ['--color-primary']
            : ['--color-primary', '--color-danger'];
        for (const fgName of labels) {
          const r = ratio(token(block, fgName), tint);
          assert.ok(
            r >= min,
            `${state} ${fgName} on ${bgName} in ${theme}: ${r.toFixed(2)} < ${min}`,
          );
        }
      }
    }
  });
}
