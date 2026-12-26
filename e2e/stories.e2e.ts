import type { Page } from '@playwright/test';
import { inflateSync } from 'node:zlib';
import { STORY_TEMPLATES } from '../src/app/features/stories/story-templates';
import { expect, horizontalOverflow, test } from './fixtures';

function countPdfPages(pdf: Buffer): number {
  const text = pdf.toString('latin1');
  const matches = text.match(/\/Type\s*\/Page(?![a-zA-Z])/g);
  return matches ? matches.length : 0;
}

/**
 * Decodes FlateDecode streams and /ToUnicode CMaps from a Chromium-generated PDF
 * so e2e tests can verify that printed Ukrainian text is actually present in the PDF.
 */
function extractPdfText(pdf: Buffer): string {
  const raw = pdf.toString('latin1');
  const streams = new Map<number, string>();
  const objRegex = /(\d+)\s+0\s+obj\b([\s\S]*?)endobj/g;
  const objBodies = new Map<number, string>();

  for (const match of raw.matchAll(objRegex)) {
    const num = Number(match[1]);
    const body = match[2];
    objBodies.set(num, body);
    const streamMatch = /stream\r?\n([\s\S]*?)\r?\nendstream/.exec(body);
    if (!streamMatch) continue;
    const streamBytes = Buffer.from(streamMatch[1], 'latin1');
    if (/\/Filter\s*\/FlateDecode/.test(body)) {
      try {
        streams.set(num, inflateSync(streamBytes).toString('latin1'));
      } catch {
        // Skip non-standard/image streams.
      }
    } else {
      streams.set(num, streamMatch[1]);
    }
  }

  const decodeUnicodeHex = (hex: string): string => {
    let out = '';
    for (let i = 0; i + 4 <= hex.length; i += 4) {
      out += String.fromCharCode(parseInt(hex.slice(i, i + 4), 16));
    }
    return out;
  };

  const parseCMap = (cmap: string): Map<string, string> => {
    const map = new Map<string, string>();
    for (const block of cmap.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
      for (const entry of block[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)) {
        map.set(entry[1].toUpperCase(), decodeUnicodeHex(entry[2]));
      }
    }
    for (const block of cmap.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
      for (const entry of block[1].matchAll(
        /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*(?:<([0-9A-Fa-f]+)>|\[([^\]]+)\])/g,
      )) {
        const start = parseInt(entry[1], 16);
        const end = parseInt(entry[2], 16);
        const width = entry[1].length;
        if (entry[3]) {
          let code = parseInt(entry[3], 16);
          for (let cid = start; cid <= end; cid++, code++) {
            map.set(
              cid.toString(16).toUpperCase().padStart(width, '0'),
              String.fromCodePoint(code),
            );
          }
        } else if (entry[4]) {
          const targets = [...entry[4].matchAll(/<([0-9A-Fa-f]+)>/g)].map((m) =>
            decodeUnicodeHex(m[1]),
          );
          for (let cid = start, i = 0; cid <= end && i < targets.length; cid++, i++) {
            map.set(cid.toString(16).toUpperCase().padStart(width, '0'), targets[i]);
          }
        }
      }
    }
    return map;
  };

  // Map font object id -> ToUnicode CMap.
  const fontCMaps = new Map<number, Map<string, string>>();
  for (const [num, body] of objBodies) {
    const toUnicode = /\/ToUnicode\s+(\d+)\s+0\s+R/.exec(body);
    if (toUnicode) {
      const cmapStream = streams.get(Number(toUnicode[1]));
      if (cmapStream) fontCMaps.set(num, parseCMap(cmapStream));
    }
  }

  // Map font resource name (/F1, /F2, ...) -> CMap across pages.
  const namedCMaps = new Map<string, Map<string, string>>();
  for (const body of objBodies.values()) {
    const fontDict = /\/Font\s*<<([\s\S]*?)>>/.exec(body);
    if (!fontDict) continue;
    for (const ref of fontDict[1].matchAll(/\/(F\d+)\s+(\d+)\s+0\s+R/g)) {
      const cmap = fontCMaps.get(Number(ref[2]));
      if (cmap) namedCMaps.set(ref[1], cmap);
    }
  }

  const chunks: string[] = [];
  for (const content of streams.values()) {
    if (!content.includes('BT')) continue;
    let activeMap: Map<string, string> | undefined;
    for (const token of content.matchAll(
      /\/(F\d+)\s+[\d.]+\s+Tf|<([0-9A-Fa-f]+)>\s*Tj|\[([^\]]+)\]\s*TJ|\b(ET)\b/g,
    )) {
      if (token[1]) {
        activeMap = namedCMaps.get(token[1]);
      } else if (token[4]) {
        chunks.push(' ');
      } else if (activeMap) {
        const hexParts = token[2]
          ? [token[2]]
          : [...token[3].matchAll(/<([0-9A-Fa-f]+)>/g)].map((m) => m[1]);
        let line = '';
        for (const hex of hexParts) {
          const upper = hex.toUpperCase();
          for (let i = 0; i + 4 <= upper.length; i += 4) {
            line += activeMap.get(upper.slice(i, i + 4)) ?? '';
          }
        }
        if (line) chunks.push(line);
      }
    }
  }
  return chunks.join('').replace(/\s+/g, ' ').trim();
}

test.describe('social stories', () => {
  test('create from template, edit text, read with keyboard, and open print preview', async ({
    page,
  }) => {
    await page.goto('/stories');
    await expect(page.getByRole('heading', { level: 1, name: 'Соціальні історії' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Готові шаблони' })).toBeVisible();

    // Create from a starter template in one tap.
    await page.getByRole('button', { name: 'Створити копію історії «Я мию руки»' }).click();
    await page.waitForURL(/\/stories\/[^/]+\/edit$/);
    await expect(page.getByLabel('Назва історії')).toHaveValue('Я мию руки');
    await expect(page.getByText('✓ Збережено')).toBeVisible();

    // Edit page 1 text and verify autosave + persistence after reload.
    const page1 = page.getByLabel('Текст сторінки 1');
    await page1.fill('Перед обідом я спокійно мию руки.');
    await expect(page.getByText('✓ Збережено')).toBeVisible();

    await page.reload();
    await expect(page.getByLabel('Текст сторінки 1')).toHaveValue(
      'Перед обідом я спокійно мию руки.',
    );

    // Open kid-facing reader and step through all 5 pages with the keyboard.
    await page.getByRole('link', { name: 'Читати' }).click();
    await page.waitForURL(/\/stories\/[^/]+\/read$/);
    const dialog = page.getByRole('dialog', { name: /Я мию руки/ });
    await expect(dialog.getByText('Перед обідом я спокійно мию руки.')).toBeVisible();
    await expect(dialog.locator('img').first()).toBeVisible();

    // Advance through all 5 pages using ArrowRight to reach the calm end screen.
    for (let i = 0; i < 5; i++) {
      await page.keyboard.press('ArrowRight');
    }
    await expect(dialog.getByRole('heading', { name: 'Історію прочитано!' })).toBeVisible();

    // Restart and exit reader via Escape.
    await dialog.getByRole('button', { name: 'Читати ще раз' }).click();
    await expect(dialog.getByText('Перед обідом я спокійно мию руки.')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.waitForURL(/\/stories\/[^/]+\/edit$/);

    // Open A4 print preview and test 1, 2, 4 pages per sheet + cut lines + attribution.
    await page.getByRole('link', { name: 'Друк' }).click();
    await page.waitForURL(/\/stories\/[^/]+\/print$/);

    const sheets = page.locator('.print-sheet');
    // Default is 2 per sheet -> 5 pages = 3 A4 sheets.
    await expect(sheets).toHaveCount(3);
    await expect(sheets.first().locator('.attribution-text')).toContainText('ARASAAC');
    await expect(sheets.first().locator('.crop-mark')).toHaveCount(4);

    // Switch to 4 per sheet -> 5 pages = 2 A4 sheets.
    await page.getByLabel('Сторінок на аркуші').selectOption('4');
    await expect(sheets).toHaveCount(2);

    // Switch to 1 per sheet -> 5 pages = 5 A4 sheets, no cut marks.
    await page.getByLabel('Сторінок на аркуші').selectOption('1');
    await expect(sheets).toHaveCount(5);
    await expect(sheets.first().locator('.crop-mark')).toHaveCount(0);

    // Verify print stylesheet keeps white paper and hides toolbar and sr-only heading.
    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('.print-tools')).toBeHidden();
    await expect(page.locator('h1.sr-only')).toBeHidden();
    await expect(sheets.first()).toBeVisible();
  });

  test('prints exact PDF sheet counts (6/3/2) for a 6-page story without an extra title sheet', async ({
    page,
  }) => {
    await page.goto('/stories');
    await page
      .getByRole('button', { name: 'Створити копію історії «Коли звучить тривога»' })
      .click();
    await page.waitForURL(/\/stories\/[^/]+\/edit$/);
    await expect(page.getByText('✓ Збережено')).toBeVisible();

    await page.getByRole('link', { name: 'Друк' }).click();
    await page.waitForURL(/\/stories\/[^/]+\/print$/);

    const sheets = page.locator('.print-sheet');
    const select = page.getByLabel('Сторінок на аркуші');

    for (const [perSheet, expectedSheets] of [
      ['1', 6],
      ['2', 3],
      ['4', 2],
    ] as const) {
      await select.selectOption(perSheet);
      await expect(sheets).toHaveCount(expectedSheets);
      await page.emulateMedia({ media: 'print' });
      await expect(page.locator('h1.sr-only')).toBeHidden();
      const pdf = await page.pdf({ format: 'A4', printBackground: true });
      expect(countPdfPages(pdf), `${perSheet} per sheet PDF page count`).toBe(expectedSheets);
      await page.emulateMedia({ media: 'screen' });
    }
  });

  test('warns on print text overflow instead of clipping silently and preserves picture height', async ({
    page,
  }) => {
    await page.goto('/stories');
    await page.getByRole('button', { name: 'Створити копію історії «Я мию руки»' }).click();
    await page.waitForURL(/\/stories\/[^/]+\/edit$/);
    await expect(page.getByText('✓ Збережено')).toBeVisible();

    // Pick XL uppercase text and fill page 1 up to the 280-char limit so 4-per-sheet overflows.
    await page.getByRole('button', { name: 'Дуже великий' }).click();
    await page.getByRole('button', { name: 'ВЕЛИКІ' }).click();
    const longSentence =
      'Перед обідом, після прогулянки на свіжому повітрі та після малювання фарбами я відкриваю кран із теплою водою, намилюю долоні та пальчики з усіх боків, а потім ретельно змиваю піну, закриваю кран і витираю руки чистим сухим рушником перед тим, як повернутися до улюблених ігор.';
    await page.getByLabel('Текст сторінки 1').fill(longSentence);
    await expect(page.getByText('✓ Збережено')).toBeVisible();

    await page.getByRole('link', { name: 'Друк' }).click();
    await page.waitForURL(/\/stories\/[^/]+\/print$/);

    // At 4 pages per sheet with XL 280-char text, the cell overflows and shows a Ukrainian warning.
    await page.getByLabel('Сторінок на аркуші').selectOption('4');
    const warning = page.locator('.overflow-warning');
    await expect(warning).toBeVisible();
    await expect(warning).toContainText('Оберіть менше сторінок на аркуші або скоротіть текст');

    // Pictures inside the overflowing print cell still preserve a visible minimum height.
    const picBox = await page
      .locator('.booklet-page')
      .first()
      .locator('.booklet-pic')
      .first()
      .boundingBox();
    expect(picBox).not.toBeNull();
    expect(picBox!.height).toBeGreaterThan(40);

    // Switching to 1 page per sheet resolves the overflow and clears the warning.
    await page.getByLabel('Сторінок на аркуші').selectOption('1');
    await expect(warning).toBeHidden();
  });

  test('matches print dimensions on screen, warns on 2-picture Nunito XL 269-char 4-up repro, and preserves full PDF text when fitting', async ({
    page,
  }) => {
    await page.goto('/stories');
    await page.getByRole('button', { name: 'Створити копію історії «Я мию руки»' }).click();
    await page.waitForURL(/\/stories\/[^/]+\/edit$/);
    await expect(page.getByText('✓ Збережено')).toBeVisible();

    // Page 1 of «Я мию руки» already has two pictures; set Nunito XL and ~269 chars.
    await expect(
      page.getByRole('button', { name: 'Прибрати другу картинку на сторінці 1' }),
    ).toBeVisible();

    await page.getByRole('button', { name: 'Дуже великий' }).click();
    const text269 =
      'Перед обідом, після прогулянки надворі та після малювання фарбами я відкриваю кран із теплою водою, намилюю долоні та пальчики з усіх боків, а потім ретельно змиваю піну, закриваю кран та витираю руки чистим і сухим рушником перед тим, як повернутися до улюблених ігор.';
    expect(text269.length).toBe(269);
    await page.getByLabel('Текст сторінки 1').fill(text269);
    await expect(page.getByText('✓ Збережено')).toBeVisible();

    await page.getByRole('link', { name: 'Друк' }).click();
    await page.waitForURL(/\/stories\/[^/]+\/print$/);
    await page.evaluate(() => document.fonts.ready);
    await page.getByLabel('Сторінок на аркуші').selectOption('4');

    // Screen preview cell width and height match actual print layout dimensions.
    const screenCell = await page.locator('.booklet-page').first().boundingBox();
    expect(screenCell).not.toBeNull();
    await page.emulateMedia({ media: 'print' });
    const printCell = await page.locator('.booklet-page').first().boundingBox();
    expect(printCell).not.toBeNull();
    expect(Math.abs(screenCell!.width - printCell!.width)).toBeLessThanOrEqual(2);
    expect(Math.abs(screenCell!.height - printCell!.height)).toBeLessThanOrEqual(2);
    await page.emulateMedia({ media: 'screen' });

    // Screen preview overflow state must agree with actual print layout, and if no warning shows,
    // the full 269-char text must be present in the generated PDF.
    const warning = page.locator('.overflow-warning');
    const warningVisible = await warning.isVisible();
    await page.emulateMedia({ media: 'print' });
    const pdf4 = await page.pdf({ format: 'A4', printBackground: true });
    const pdf4Text = extractPdfText(pdf4);
    const cellOverflowsInPrint = await page
      .locator('.booklet-page')
      .first()
      .evaluate((el) => {
        const text = el.querySelector<HTMLElement>('.booklet-text');
        const style = getComputedStyle(el);
        const padBottom = parseFloat(style.paddingBottom) || 0;
        const borderBottom = parseFloat(style.borderBottomWidth) || 0;
        const cellRect = el.getBoundingClientRect();
        const textRect = text?.getBoundingClientRect();
        const textPastContent =
          !!textRect && textRect.bottom > cellRect.bottom - borderBottom - padBottom + 2;
        return el.scrollHeight > el.clientHeight + 1 || textPastContent;
      });
    await page.emulateMedia({ media: 'screen' });

    const compact = (value: string) => value.replace(/\s+/g, '');

    expect(warningVisible, 'screen warning must match real print overflow').toBe(
      cellOverflowsInPrint,
    );
    if (!cellOverflowsInPrint) {
      expect(compact(pdf4Text)).toContain(compact(text269));
    }

    // Switching to 1-per-sheet clears any warning and includes the full 269-char text in the PDF.
    await page.getByLabel('Сторінок на аркуші').selectOption('1');
    await expect(warning).toBeHidden();
    await page.emulateMedia({ media: 'print' });
    const pdf1 = await page.pdf({ format: 'A4', printBackground: true });
    await page.emulateMedia({ media: 'screen' });
    const pdf1Text = extractPdfText(pdf1);
    expect(compact(pdf1Text)).toContain(compact(text269));
  });

  for (const viewport of [
    { width: 320, height: 568 },
    { width: 568, height: 320 },
  ]) {
    for (const { title, pages } of STORY_TEMPLATES) {
      test(`reader renders «${title}» cleanly at ${viewport.width}x${viewport.height}`, async ({
        page,
      }) => {
        await page.setViewportSize(viewport);
        await page.goto('/stories');
        await page.getByRole('button', { name: `Створити копію історії «${title}»` }).click();
        await page.waitForURL(/\/stories\/[^/]+\/edit$/);
        await expect(page.getByText('✓ Збережено')).toBeVisible();

        await page.getByRole('link', { name: 'Читати' }).click();
        await page.waitForURL(/\/stories\/[^/]+\/read$/);

        const dialog = page.getByRole('dialog', { name: new RegExp(title) });
        const totalDots = pages.length;
        await expect(dialog.locator('.dot-btn')).toHaveCount(totalDots);
        expect(totalDots).toBeGreaterThanOrEqual(5);

        for (let step = 0; step < totalDots; step++) {
          await expect(dialog.locator('.page-counter')).toHaveText(`${step + 1} / ${totalDots}`);
          const card = dialog.locator('.story-page');
          const sentence = dialog.locator('.page-sentence');
          const images = dialog.locator('.picture-card img');

          await expect(card).toBeVisible();
          await expect(sentence).toBeVisible();

          const imgCount = await images.count();
          expect(imgCount, `${title} page ${step + 1} images`).toBeGreaterThan(0);
          for (let imgIdx = 0; imgIdx < imgCount; imgIdx++) {
            const img = images.nth(imgIdx);
            await expect(img, `${title} page ${step + 1} img ${imgIdx}`).toBeVisible();
            const imgBox = await img.boundingBox();
            expect(imgBox, `${title} page ${step + 1} img ${imgIdx}`).not.toBeNull();
            expect(
              imgBox!.height,
              `${title} page ${step + 1} img ${imgIdx} height`,
            ).toBeGreaterThan(0);
          }

          const cardBox = await card.boundingBox();
          const textBox = await sentence.boundingBox();
          expect(cardBox).not.toBeNull();
          expect(textBox).not.toBeNull();
          expect(textBox!.x, `${title} page ${step + 1} text left`).toBeGreaterThanOrEqual(
            cardBox!.x - 1,
          );
          expect(
            textBox!.x + textBox!.width,
            `${title} page ${step + 1} text right`,
          ).toBeLessThanOrEqual(cardBox!.x + cardBox!.width + 1);
          expect(textBox!.y, `${title} page ${step + 1} text top`).toBeGreaterThanOrEqual(
            cardBox!.y - 1,
          );
          expect(
            textBox!.y + textBox!.height,
            `${title} page ${step + 1} text bottom`,
          ).toBeLessThanOrEqual(cardBox!.y + cardBox!.height + 1);

          const nextBtn = dialog.getByRole('button', { name: /Далі/ });
          await nextBtn.scrollIntoViewIfNeeded();
          await expect(nextBtn).toBeVisible();
          await nextBtn.click();
        }

        // End screen: restart button must be reachable and restart cleanly.
        await expect(dialog.getByRole('heading', { name: 'Історію прочитано!' })).toBeVisible();
        const restartBtn = dialog.getByRole('button', { name: 'Читати ще раз' });
        await restartBtn.scrollIntoViewIfNeeded();
        await expect(restartBtn).toBeVisible();
        const restartBox = await restartBtn.boundingBox();
        expect(restartBox, `${title} restart button box`).not.toBeNull();
        expect(restartBox!.y + restartBox!.height).toBeLessThanOrEqual(viewport.height + 1);
        await restartBtn.click();
        await expect(dialog.locator('.page-counter')).toContainText(`1 / ${totalDots}`);
      });
    }
  }

  test('template cards fit phones and desktops without clipping', async ({ page }) => {
    await page.goto('/stories');
    const cards = page.locator('.template-tile');
    await expect(cards).toHaveCount(STORY_TEMPLATES.length);
    await page.evaluate(() => document.fonts.ready);
    for (const width of [320, 390, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 800 });
      expect(await horizontalOverflow(page), String(width)).toBe(0);
      const clipped = await cards.evaluateAll((items) =>
        items
          .filter(
            (el) => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1,
          )
          .map((el) => el.textContent),
      );
      expect(clipped, String(width)).toEqual([]);
    }
  });

  test('stories list supports duplicate, rename, and delete', async ({ page }) => {
    await page.goto('/stories');
    await page
      .getByRole('button', { name: 'Створити копію історії «Коли звучить тривога»' })
      .click();
    await page.waitForURL(/\/stories\/[^/]+\/edit$/);
    await expect(page.getByText('✓ Збережено')).toBeVisible();

    await page.getByRole('link', { name: '← Історії' }).click();
    await page.waitForURL(/\/stories$/);

    const cards = page.locator('app-story-card');
    await expect(cards).toHaveCount(1);
    await expect(cards.first()).toContainText('Коли звучить тривога');

    // Duplicate.
    await cards
      .first()
      .getByRole('button', { name: /Інші дії/ })
      .click();
    await cards.first().getByRole('button', { name: 'Дублювати' }).click();
    await expect(cards).toHaveCount(2);

    // Rename the duplicated story.
    await cards
      .first()
      .getByRole('button', { name: /Інші дії/ })
      .click();
    await cards.first().getByRole('button', { name: 'Перейменувати' }).click();
    await cards.first().getByLabel('Назва історії').fill('Наше укриття');
    await cards.first().getByRole('button', { name: 'Зберегти' }).click();
    await expect(cards.first()).toContainText('Наше укриття');

    // Delete the renamed story.
    await cards
      .first()
      .getByRole('button', { name: /Інші дії/ })
      .click();
    await cards.first().getByRole('button', { name: 'Видалити' }).click();
    const confirm = page.getByRole('dialog', { name: 'Видалити історію' });
    await confirm.getByRole('button', { name: 'Видалити' }).click();
    await expect(cards).toHaveCount(1);
  });
});

test('a ready story can be read before making a copy of it', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/stories');
  await page.getByRole('link', { name: /^Я йду до перукаря/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Я йду до перукаря' })).toBeVisible();
  const pages = page.getByRole('list', { name: 'Сторінки історії' }).getByRole('listitem');
  await expect(pages).toHaveCount(5);
  await expect(pages.first()).toContainText('Сьогодні я йду до перукаря.');
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);

  // Another story opens in the same page, then a copy of it opens in the editor.
  const next = page.getByRole('region', { name: 'Інші готові історії' }).getByRole('link').first();
  const title = (await next.textContent())!.trim();
  await next.click();
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
  await page.getByRole('button', { name: 'Створити свою копію' }).dblclick();
  await page.waitForURL(/\/stories\/[^/]+\/edit$/);
  await expect(page.getByLabel('Назва історії')).toHaveValue(title);
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
  await page.goto('/stories');
  await expect(page.locator('app-story-card')).toHaveCount(1);

  await page.goto('/stories/ready/no-such-story');
  await expect(page.getByRole('heading', { name: 'Історію не знайдено' })).toBeVisible();
});

/** Names and sizes of the tables that reading a ready story must leave empty. */
const stored = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<number[]>((resolve, reject) => {
        const open = indexedDB.open('visual-supports-ua');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const names = ['stories', 'symbols', 'recordings'];
          const tx = open.result.transaction(names);
          const counts = names.map((name) => tx.objectStore(name).count());
          tx.oncomplete = () => {
            open.result.close();
            resolve(counts.map((request) => request.result));
          };
        };
      }),
  );

test.describe('reading a ready story without a copy', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('from the list to the reader and back: read aloud, reload, nothing stored', async ({
    page,
  }) => {
    // The real list of voice files: the page must have one, not the voice of the device.
    await page.route('**/audio/manifest.json', (route) => route.continue());
    const voices: string[] = [];
    page.on('request', (request) => {
      if (/\/audio\/uk\/.+\.mp3/.test(request.url())) voices.push(request.url());
    });
    await page.goto('/stories?q=перукар');
    await page.getByRole('link', { name: /^Я йду до перукаря/ }).click();
    const read = page.getByRole('link', { name: 'Читати', exact: true });
    await read.click();
    await expect(page).toHaveURL(/\/stories\/ready\/haircut\/read\?q=/);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      /\/stories\/ready\/haircut$/,
    );
    const dialog = page.getByRole('dialog', { name: /Я йду до перукаря/ });
    await expect(dialog.getByRole('heading', { level: 1 })).toBeFocused();
    await expect(dialog.locator('.picture-card img')).toHaveCount(2);
    await dialog.getByRole('button', { name: 'Прочитати сторінку 1 вголос' }).click();
    await expect.poll(() => voices.length).toBe(1);

    await dialog.getByRole('button', { name: 'Далі' }).click();
    await expect(dialog.locator('.page-counter')).toHaveText(/^\s*2 \//);
    await page.reload();
    await expect(dialog.locator('.page-counter')).toHaveText(/^\s*1 \/ 5/);
    for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowRight');
    await expect(dialog.getByRole('heading', { name: 'Історію прочитано!' })).toBeFocused();

    // The way out is one step back, also after the reload, and so is the next one to the list.
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(/\/stories\/ready\/haircut\?q=/);
    await expect(page.getByRole('heading', { level: 1, name: 'Я йду до перукаря' })).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(/\/stories\?q=/);
    await expect(page.getByRole('searchbox', { name: 'Пошук історій' })).toHaveValue('перукар');
    await expect(page.locator('app-story-card')).toHaveCount(0);
    expect(await stored(page)).toEqual([0, 0, 0]);
  });

  test('«Назад» of the browser leaves the reader, and the focus returns to «Читати»', async ({
    page,
  }) => {
    await page.goto('/stories/ready/haircut');
    const read = page.getByRole('link', { name: 'Читати', exact: true });
    await read.click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(/\/stories\/ready\/haircut$/);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(read).toBeFocused();
  });

  test('opened by its own address, it closes to the page of the story', async ({ page }) => {
    await page.goto('/stories/ready/haircut/read');
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(/\/stories\/ready\/haircut$/);
  });

  test('without its pictures the text stays, and no broken picture is shown', async ({ page }) => {
    await page.route('https://static.arasaac.org/**', (route) => route.abort());
    await page.goto('/stories/ready/haircut/read');
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText('Сьогодні я йду до перукаря.')).toBeVisible();
    const pictures = dialog.locator('.picture-card img');
    await expect(pictures).toHaveCount(2);
    for (const picture of await pictures.all()) await expect(picture).toBeHidden();
    await expect(dialog.getByRole('button', { name: 'Далі' })).toBeInViewport();
  });
});

test.describe('finding a story on a phone', () => {
  test.use({ viewport: { width: 390, height: 780 } });

  const search = (page: Page) => page.getByRole('searchbox', { name: 'Пошук історій' });
  const tiles = (page: Page) => page.locator('.template-tile');

  test('search and category survive a preview, by link, by «Назад» and by reload', async ({
    page,
  }) => {
    await page.goto('/stories');
    await search(page).fill('лікар');
    await expect(tiles(page).first()).toContainText('Я йду до лікаря');
    // Sections without a match do not push the results down.
    await expect(page.locator('.chip')).toHaveText([/Усі/, /Здоров’я/, /Дім і родина/]);
    await expect(page.getByText('У вас ще немає збережених історій')).toBeVisible();
    const chip = page.getByRole('button', { name: /^Дім і родина/ });
    await page.getByRole('button', { name: /^Здоров’я/ }).click();
    const count = await tiles(page).count();
    await expect(
      page.getByRole('status').filter({ hasText: new RegExp(`«Здоров’я»\\s—\\s${count}$`) }),
    ).toBeVisible();
    await expect(page).toHaveURL(/category=health/);

    const canonical = page.locator('link[rel="canonical"]');
    await expect(canonical).toHaveAttribute('href', /\/stories$/);
    const restored = async () => {
      await expect(search(page)).toHaveValue('лікар');
      await expect(page.getByRole('button', { name: /^Здоров’я/ })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await expect(chip).toHaveAttribute('aria-pressed', 'false');
      await expect(tiles(page)).toHaveCount(count);
    };
    const preview = page.getByRole('link', { name: /^Я йду до лікаря/ });
    await preview.click();
    await expect(page.getByRole('heading', { level: 1, name: 'Я йду до лікаря' })).toBeVisible();
    await expect(canonical).toHaveAttribute('href', /\/stories\/ready\/doctor$/);
    await page.getByRole('link', { name: '← Усі історії' }).click();
    await restored();

    await preview.click();
    await expect(page.getByRole('heading', { level: 1, name: 'Я йду до лікаря' })).toBeVisible();
    await page.goBack();
    await restored();
    await page.reload();
    await restored();
  });

  test('typing by keyboard keeps the focus and the scroll, and one step back leaves the page', async ({
    page,
  }) => {
    await page.goto('/about');
    await page.goto('/stories');
    await search(page).focus();
    await page.keyboard.type('школа', { delay: 120 });
    await expect(page).toHaveURL(/q=/);
    await expect(search(page)).toBeFocused();
    await expect(search(page)).toHaveValue('школа');
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: /^Усі/ })).toBeFocused();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    const top = await page.evaluate(() => {
      window.scrollBy(0, 150);
      return window.scrollY;
    });
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/category=school/);
    await expect(page.getByRole('button', { name: /^Школа/ })).toBeFocused();
    expect(await page.evaluate(() => window.scrollY)).toBe(top);
    await page.goBack();
    await expect(page).toHaveURL(/\/about$/);
  });

  test('the teacher’s own stories stay first, and nothing found in either is said once', async ({
    page,
  }) => {
    await page.goto('/stories');
    await page.getByRole('button', { name: 'Створити копію історії «Я йду до лікаря»' }).click();
    await page.waitForURL(/\/stories\/[^/]+\/edit$/);
    await expect(page.getByText('✓ Збережено')).toBeVisible();
    await page.goto('/stories');
    await expect(page.locator('app-story-card')).toHaveCount(1);
    await search(page).fill('лікарі');
    await expect(page.locator('app-story-card')).toHaveCount(1);
    await expect(page.locator('section > h2')).toHaveText(['Збережені історії', 'Готові шаблони']);
    await expect(page.getByText(/ваших історій\s—\s1, готових\s—\s\d+/)).toBeVisible();

    await search(page).fill('qwertyuiop');
    await expect(page.getByRole('heading', { name: 'Нічого не знайдено' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Збережені історії' })).toBeHidden();
    await page.getByRole('button', { name: 'Очистити пошук' }).click();
    await expect(search(page)).toBeFocused();
    await expect(page.locator('app-story-card')).toHaveCount(1);
  });

  test('many saved stories found do not hide the ready ones: a button leads to them', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto('/stories');
    await page.getByRole('button', { name: 'Створити копію історії «Я йду до лікаря»' }).click();
    await page.waitForURL(/\/stories\/[^/]+\/edit$/);
    await expect(page.getByText('✓ Збережено')).toBeVisible();
    await page.goto('/stories');
    const cards = page.locator('app-story-card');
    for (const count of [2, 3, 4]) {
      // The menu closes after each copy.
      await cards
        .first()
        .getByRole('button', { name: /^Інші дії/ })
        .click();
      await page.getByRole('button', { name: 'Дублювати' }).click();
      await expect(cards).toHaveCount(count);
    }
    const jump = page.getByRole('button', { name: 'До готових історій' });
    await expect(jump).toHaveCount(0);
    await search(page).fill('лікар');
    await expect(jump).toBeInViewport();
    expect(await horizontalOverflow(page)).toBe(0);
    const heading = page.getByRole('heading', { name: 'Готові шаблони' });
    await expect(heading).not.toBeInViewport();
    await jump.press('Enter');
    await expect(heading).toBeFocused();
    await expect(heading).toBeInViewport({ ratio: 1 });
    // Not under the sticky header, and the next Tab goes on from there.
    const header = (await page.locator('header.app-header').boundingBox())!;
    expect((await heading.boundingBox())!.y).toBeGreaterThanOrEqual(header.y + header.height);
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: /^Усі/ })).toBeFocused();
    // Only the saved stories match, or only the ready ones: nothing to jump to.
    await search(page).fill('перукар');
    await expect(tiles(page)).not.toHaveCount(0);
    await expect(jump).toHaveCount(0);
  });

  test('search, chips and messages fit narrow screens and enlarged text', async ({ page }) => {
    for (const url of [
      '/stories?q=лікар',
      '/stories?q=ліфт&category=feelings',
      '/stories?q=qwertyuiop',
    ]) {
      await page.goto(url);
      await expect(search(page)).toBeVisible();
      for (const size of [16, 24]) {
        await page.addStyleTag({ content: `html { font-size: ${size}px !important; }` });
        for (const width of [320, 390]) {
          await page.setViewportSize({ width, height: 780 });
          expect(await horizontalOverflow(page), `${url} ${size}px ${width}`).toBe(0);
          const cut = await page
            .locator('main :is(a, button, input)')
            .evaluateAll((all) =>
              all
                .filter((el) => el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1)
                .map((el) => el.textContent?.trim()),
            );
          expect(cut, `${url} ${size}px ${width}`).toEqual([]);
        }
      }
    }
  });

  test('a board search that finds nothing leads to the ready stories', async ({ page }) => {
    for (const [url, name] of [
      ['/', 'Пошук дошок'],
      ['/templates', 'Пошук готових дошок'],
    ]) {
      await page.goto(url);
      await page.getByRole('searchbox', { name }).fill('перукаря');
      await page.getByRole('link', { name: 'Знайдено 1 готову історію' }).click();
      await expect(search(page)).toHaveValue('перукаря');
      await expect(tiles(page)).toHaveCount(1);
    }
  });
});

test('typing in the search while a new story opens does not cancel its editor', async ({
  page,
}) => {
  await page.goto('/stories');
  const search = page.getByRole('searchbox', { name: 'Пошук історій' });
  await expect(search).toBeVisible();
  // The editor's code arrives slowly, so the search is still on the screen meanwhile.
  await page.route('**/*.js', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    await route.continue();
  });
  await page.getByRole('button', { name: /Нова історія/ }).click();
  await search.pressSequentially('лік');
  await page.waitForURL(/\/stories\/[^/?]+\/edit$/);
});

test('deleting the only story a search finds moves the focus to the message', async ({ page }) => {
  await page.goto('/stories');
  await page.getByRole('button', { name: /Нова історія/ }).click();
  await page.waitForURL(/\/stories\/[^/]+\/edit$/);
  await page.locator('.story-title').fill('Унікум');
  await expect(page.getByText('✓ Збережено')).toBeVisible();
  await page.goto('/stories?q=унікум');
  await page.getByRole('button', { name: /^Інші дії для/ }).click();
  await page.getByRole('button', { name: 'Видалити', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Видалити' }).click();
  await expect(page.getByRole('heading', { name: 'Нічого не знайдено' })).toBeFocused();
});

for (const width of [320, 390]) {
  test(`${width}px: the picture buttons and the sample text fit the story editor`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/stories');
    await page.getByRole('button', { name: 'Створити копію історії «Я мию руки»' }).click();
    await page.waitForURL(/\/stories\/[^/]+\/edit$/);
    const buttons = page.locator('.page-card').first().locator('.slot-btn');
    await expect(buttons).toHaveCount(4);
    const boxes = await buttons.evaluateAll((all) =>
      all.map((button) => ({
        cut: button.scrollWidth > button.clientWidth,
        height: button.getBoundingClientRect().height,
        // Inside its own picture's column, so it cannot meet the next one's buttons.
        outside:
          button.getBoundingClientRect().right >
          button.closest('.picture-slot')!.getBoundingClientRect().right + 1,
      })),
    );
    for (const box of boxes) {
      expect(box).toMatchObject({ cut: false, outside: false });
      expect(box.height).toBeGreaterThanOrEqual(44);
    }

    await page.getByRole('button', { name: 'Додати сторінку' }).click();
    const text = page.locator('.page-text').last();
    await expect(text).toHaveValue('');
    await expect(text).toHaveAccessibleDescription(/одне-два короткі речення/);
    for (const size of await page
      .getByRole('group', { name: 'Розмір тексту' })
      .getByRole('button')
      .all()) {
      await size.click();
      await page.getByRole('button', { name: 'ВЕЛИКІ' }).click();
      const [inner, all] = await text.evaluate((area) => [area.clientHeight, area.scrollHeight]);
      expect(all, await size.innerText()).toBeLessThanOrEqual(inner);
    }
    expect(await horizontalOverflow(page)).toBe(0);
  });
}
