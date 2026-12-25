import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import type { Board } from '../src/app/core/models';
import { brokenWords, expect, test } from './fixtures';
import { setStyle, storeSchedule } from './own-schedule';

// A token board on the child's screen: the reward and every token in view, and nothing moves.

const SIZES = [
  [320, 568],
  [390, 844],
  [568, 320],
  [844, 390],
  [768, 1024],
  [1024, 768],
];

const LONG = 'Дивитися мультфільми разом';

async function show(page: Page, count: number, done: number, kid = false, name = LONG) {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Мої дошки' })).toBeVisible();
  // A stored schedule brings the picture; then the same record becomes a token board.
  const steps = Array.from({ length: count }, (_, i) => ({ photo: i === 0, done: i < done }));
  await storeSchedule(page, 'tokens', 'Жетони', steps);
  await page.evaluate(
    (label) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('visual-supports-ua');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction('boards', 'readwrite');
          const boards = tx.objectStore('boards');
          const get = boards.get('tokens');
          get.onsuccess = () => {
            const board: Board = get.result;
            const reward = { symbolId: 'photo:tokens-0', label };
            boards.put({ ...board, type: 'token', reward });
          };
          tx.oncomplete = () => (open.result.close(), resolve());
          tx.onerror = () => reject(tx.error);
        };
      }),
    name,
  );
  await setStyle(page, 'tokens', { tokenCount: count });
  if (kid) await page.evaluate(() => sessionStorage.setItem('vs-ua-kid-session', '1'));
  await page.goto('/board/tokens/show' + (kid ? '?from=kid' : ''));
  await expect(page.locator('.token-slot')).toHaveCount(count);
  await expect(page.locator('.reward-zone .card-image')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

const PARTS =
  '.token-slot, .reward-heading, .reward-zone .symbol-card, .reward-zone .card-image, .token-progress';

const places = (page: Page) =>
  page.locator(PARTS).evaluateAll((parts) =>
    parts.map((part) => {
      const { x, y, width, height } = part.getBoundingClientRect();
      return [x, y, width, height].map(Math.round);
    }),
  );

/** Everything a child would stumble over; empty when the board is fine. */
const problems = (page: Page) =>
  page.evaluate((selector) => {
    const found: string[] = [];
    const board = document.querySelector('.token-board')!.getBoundingClientRect();
    const parts = [...document.querySelectorAll(`${selector}, .board-finished-bar button`)];
    const boxes = parts.map((part) => part.getBoundingClientRect());
    parts.forEach((part, i) => {
      const name = part.className;
      const box = boxes[i];
      if (
        box.left < board.left ||
        box.right > board.right ||
        box.top < board.top ||
        box.bottom > board.bottom
      ) {
        found.push(`${name} is off the board`);
      }
      const small = part.matches('.card-image') ? 40 : 44;
      if (part.matches('button, img') && Math.min(box.width, box.height) < small) {
        found.push(`${name} is small`);
      }
      boxes.slice(0, i).forEach((other, j) => {
        const apart =
          box.left >= other.right - 1 ||
          box.right <= other.left + 1 ||
          box.top >= other.bottom - 1 ||
          box.bottom <= other.top + 1;
        if (!apart && !parts[j].contains(part)) found.push(`${name} covers ${parts[j].className}`);
      });
    });
    const label = document.querySelector('.reward-zone .card-label')!.getBoundingClientRect();
    const card = document.querySelector('.reward-zone .symbol-card')!.getBoundingClientRect();
    if (label.bottom > card.bottom) found.push('the name of the reward is cut');
    const rows = new Set(
      [...document.querySelectorAll('.token-slot')].map((s) => s.getBoundingClientRect().top),
    );
    const slots = document.querySelectorAll('.token-slot').length;
    if (rows.size !== Math.ceil(slots / 5)) found.push('the tokens are wrapped');
    return found;
  }, PARTS);

for (const count of [3, 5, 10]) {
  test(`${count} tokens and the reward are in view, and nothing moves`, async ({ page }) => {
    await show(page, count, 1);
    for (const [width, height] of SIZES) {
      await page.setViewportSize({ width, height });
      const at = `${width}×${height}`;
      await expect.poll(() => problems(page), { message: at }).toEqual([]);
      const start = await places(page);
      const token = page.locator('.token-slot').nth(1);
      for (const pressed of ['true', 'false']) {
        await token.click();
        await expect(token).toHaveAttribute('aria-pressed', pressed);
        await page.mouse.move(0, 0); // Under the pointer a token is a little larger.
        await expect.poll(() => places(page), { message: at }).toEqual(start);
        await page.waitForTimeout(600);
      }
    }
  });

  test(`taking one of ${count} tokens from a finished board moves nothing`, async ({ page }) => {
    await show(page, count, count, true);
    for (const [width, height] of SIZES) {
      await page.setViewportSize({ width, height });
      const at = `${width}×${height}`;
      await expect(page.getByRole('button', { name: 'До вибору' })).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      await expect.poll(() => problems(page), { message: at }).toEqual([]);
      const start = await places(page);
      await page.locator('.token-slot').last().click();
      await expect(page.locator('.board-finished-bar')).toHaveCount(0);
      await page.mouse.move(0, 0);
      await expect.poll(() => places(page), { message: at }).toEqual(start);
      // Given back and opened again, the board is finished for the next size.
      await page.waitForTimeout(600);
      await page.locator('.token-slot').last().click();
      await expect(page.getByText('Молодець!')).toBeVisible();
      await page.mouse.move(0, 0); // Firefox enlarges a token under a resting pointer after a reload.
      await page.reload();
    }
  });
}

const VERY_LONG = 'Пограти з друзями у велику настільну гру на килимку біля вікна';

const textAt = (page: Page, size: string) =>
  page.addStyleTag({ content: `html { font-size: ${size} !important }` });

for (const count of [3, 5, 10]) {
  for (const name of [LONG, 'Мультик']) {
    test(`text at 200 %, ${count} tokens: nothing covers or moves «${name}»`, async ({ page }) => {
      test.slow();
      await show(page, count, count, true, name);
      await textAt(page, '200%');
      for (const [width, height] of SIZES) {
        await page.setViewportSize({ width, height });
        const at = `${width}×${height}`;
        await expect(page.getByRole('button', { name: 'До вибору' })).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        await expect.poll(() => problems(page), { message: at }).toEqual([]);
        const start = await places(page);
        await page.locator('.token-slot').last().click();
        await expect(page.locator('.board-finished-bar')).toHaveCount(0);
        await page.mouse.move(0, 0);
        await expect.poll(() => places(page), { message: at }).toEqual(start);
        await page.waitForTimeout(600);
        await page.locator('.token-slot').last().click();
        await expect(page.getByText('Молодець!')).toBeVisible();
        await page.mouse.move(0, 0);
        await page.reload();
        await textAt(page, '200%');
      }
    });
  }
}

for (const name of [VERY_LONG, 'Фізкультхвилинка']) {
  test(`a long name of the reward is whole and readable: ${name}`, async ({ page }) => {
    test.slow();
    await show(page, 10, 10, true, name);
    for (const size of ['100%', '200%']) {
      await textAt(page, size);
      for (const [width, height] of SIZES) {
        await page.setViewportSize({ width, height });
        const at = `${size}, ${width}×${height}`;
        await expect.poll(() => problems(page), { message: at }).toEqual([]);
        const label = page.locator('.reward-zone .card-label');
        const font = await label.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
        expect(font, at).toBeGreaterThanOrEqual(12.5);
        expect(await brokenWords(label), at).toEqual([]);
      }
    }
  });
}

for (const count of [5, 10]) {
  test(`a short name of the reward stays large on a phone, ${count} tokens`, async ({ page }) => {
    await show(page, count, count, true, 'Мультик');
    for (const [width, height, size] of [
      [320, 568, 28],
      [390, 844, 34],
    ]) {
      await page.setViewportSize({ width, height });
      const at = `${width}×${height}`;
      await expect.poll(() => problems(page), { message: at }).toEqual([]);
      const label = page.locator('.reward-zone .card-label');
      const font = await label.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
      expect(font, at).toBeGreaterThanOrEqual(size);
    }
  });
}

test('a longer name of the reward leaves the picture its size on a phone', async ({ page }) => {
  await show(page, 5, 1);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => problems(page)).toEqual([]);
  const picture = await page.locator('.reward-zone .card-image').boundingBox();
  expect(picture!.height).toBeGreaterThanOrEqual(160);
});

test('no serious axe problems, by day and in contrast', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await show(page, 10, 10, true);
  for (const highContrast of [false, true]) {
    await setStyle(page, 'tokens', { highContrast });
    await page.reload();
    await expect(page.locator('.board-finished-bar')).toBeVisible();
    await expect.poll(() => problems(page)).toEqual([]);
    const { violations } = await new AxeBuilder({ page }).include('.token-board').analyze();
    expect(violations.filter(({ impact }) => /serious|critical/.test(impact ?? ''))).toEqual([]);
  }
});
