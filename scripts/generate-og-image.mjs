// Renders public/og-image.png (1200×630), the preview card for links shared in chats and social
// networks. Run `node scripts/generate-og-image.mjs` after changing the layout below and commit
// the PNG; the build does not run it. Uses the app's own colours, Nunito, and original drawings
// (no ARASAAC pictograms, whose licence is non-commercial share-alike).
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = fileURLToPath(new URL('..', import.meta.url));
const font = (subset, weight) =>
  readFileSync(
    `${root}node_modules/@fontsource/nunito/files/nunito-${subset}-${weight}-normal.woff2`,
  ).toString('base64');

const faces = ['cyrillic', 'latin']
  .flatMap((subset) =>
    [700, 800].map(
      (weight) => `@font-face { font-family: 'Nunito'; font-weight: ${weight}; src: url(data:font/woff2;base64,${font(subset, weight)}) format('woff2'); unicode-range: ${
        subset === 'cyrillic' ? 'U+0301, U+0400-045F, U+0490-0491, U+2116' : 'U+0000-00FF, U+2000-206F'
      }; }`,
    ),
  )
  .join('\n');

const html = `<!doctype html><html lang="uk"><meta charset="utf-8"><style>
${faces}
* { box-sizing: border-box; margin: 0; }
body { width: 1200px; height: 630px; overflow: hidden; background: #f7f4ee; color: #1c242b;
  font-family: 'Nunito', sans-serif; position: relative; }
.stripe { position: absolute; inset: 0 0 auto 0; height: 14px; background: linear-gradient(90deg, #b8332a 0 33%, #1f5c99 33% 66%, #246b42 66%); }
.brand { position: absolute; left: 72px; top: 60px; display: flex; align-items: center; gap: 18px; font-weight: 800; font-size: 34px; color: #1b6b63; }
.copy { position: absolute; left: 72px; top: 138px; width: 580px; }
h1 { font-size: 62px; line-height: 1.08; font-weight: 800; letter-spacing: -0.5px; }
.sub { margin-top: 22px; font-size: 28px; line-height: 1.3; font-weight: 700; color: #3b4852; }
.chips { position: absolute; left: 72px; bottom: 100px; display: flex; gap: 12px; }
.chip { padding: 8px 14px; border-radius: 999px; background: #1b6b63; color: #fff; font-weight: 800; font-size: 22px; white-space: nowrap; }
.url { position: absolute; left: 72px; bottom: 40px; font-size: 26px; font-weight: 700; color: #3b4852; }
.art { position: absolute; right: 56px; top: 118px; width: 460px; }
</style><body>
<div class="stripe"></div>
<div class="brand">
  <svg width="56" height="56" viewBox="0 0 28 28"><rect x="2" y="4" width="10" height="20" rx="3" fill="#b8332a"/><rect x="16" y="4" width="10" height="20" rx="3" fill="#246b42"/></svg>
  Візуальні підтримки
</div>
<div class="copy">
  <h1>Дошки й картки для дітей з аутизмом</h1>
  <p class="sub">Розклади, «Спочатку → Потім» і жетони українською — для друку чи показу.</p>
</div>
<div class="chips"><span class="chip">Безкоштовно</span><span class="chip">Без реєстрації</span><span class="chip">Працює офлайн</span></div>
<div class="url">visualhelp.party</div>
<svg class="art" viewBox="0 0 460 400" fill="none" stroke="#1c242b" stroke-width="5" stroke-linecap="round" stroke-linejoin="round">
  <rect x="6" y="6" width="448" height="388" rx="36" fill="#ffffff" stroke="#d8d2c4"/>
  <rect x="34" y="40" width="168" height="190" rx="24" fill="#dff3ec"/>
  <rect x="258" y="40" width="168" height="190" rx="24" fill="#fff1ce"/>
  <path d="M212 135h34m-14-14 14 14-14 14" stroke-width="8"/>
  <path d="M62 92q30-8 55 8 25-16 55-8v78q-28-8-55 8-27-16-55-8z" fill="#9edbc7"/>
  <path d="M117 100v78m-37-62 20 3m-20 17 20 3m37-20 20-3m-20 23 20-3"/>
  <circle cx="342" cy="135" r="54" fill="#ffcd72"/>
  <path d="M294 116q62 14 94 48m-60-82q22 22 6 46t26 56"/>
  <rect x="34" y="262" width="392" height="98" rx="24" fill="#fff1ce"/>
  <g fill="#ffcd72" stroke-width="4">
    <path id="s" d="m92 286 10 20 22 3-16 16 4 22-20-11-20 11 4-22-16-16 22-3z"/>
    <use href="#s" x="92"/><use href="#s" x="184" fill="none"/><use href="#s" x="276" fill="none"/>
  </g>
</svg>
</body></html>`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.setContent(html);
await page.evaluate(() => document.fonts.ready);
writeFileSync(`${root}public/og-image.png`, await page.screenshot({ type: 'png' }));
await browser.close();
console.log('wrote public/og-image.png');
