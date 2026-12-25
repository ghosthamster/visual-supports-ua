// A ready card set whose pictures have never been downloaded.
import AxeBuilder from '@axe-core/playwright';
import { expect, horizontalOverflow, test } from './fixtures';

for (const [width, height] of [
  [320, 568],
  [1024, 768],
]) {
  test(`${width}×${height}: says that the pictures are missing until they arrive`, async ({
    page,
    context,
  }) => {
    await page.setViewportSize({ width, height });
    // Not at once: the note must not move a card that is on the screen already.
    let fail!: () => void;
    const failing = new Promise<void>((resolve) => (fail = resolve));
    let blocked = true;
    await page.route('https://*.arasaac.org/**', async (route) => {
      if (!blocked) return route.fallback();
      await failing;
      await route.abort();
    });
    await page.goto('/sets/emotions', { waitUntil: 'domcontentloaded' });
    const cards = page.locator('.card-tile');
    const note = page.locator('#missing-note');
    const hint = page.locator('app-print-hint');
    const top = async () => (await cards.first().boundingBox())!.y;
    await expect(cards).toHaveCount(16);
    await page.evaluate(() => document.fonts.ready);
    await expect(hint).toBeVisible();
    const before = await top();
    // The place kept for the longer note is no hole under the hint: less than two lines of it.
    const spare = await page.locator('.print-notes').evaluate((notes) => {
      const text = document.createRange();
      text.selectNodeContents(notes.querySelector('app-print-hint')!);
      return notes.getBoundingClientRect().height - text.getBoundingClientRect().height;
    });
    expect(spare).toBeLessThan(50);

    fail();
    await expect(note).toHaveText(
      'Малюнки цього набору ще не завантажені: 16 із 16. Щоб картки були з малюнками, відкрийте набір з інтернетом.',
    );
    await expect(hint).toBeHidden();
    expect(await top()).toBeCloseTo(before, 0);
    expect(await horizontalOverflow(page)).toBe(0);
    await cards.first().scrollIntoViewIfNeeded();
    await expect(cards.first().locator('img')).toBeHidden();
    await expect(cards.first()).toContainText(/веселий/i);
    const { violations } = await new AxeBuilder({ page }).include('.set-detail-page').analyze();
    expect(violations.filter(({ impact }) => /serious|critical/.test(impact ?? ''))).toEqual([]);

    // Only the cards chosen for print count, and printing stays possible.
    await cards.first().click();
    await expect(note).toContainText('15 із 15');
    await expect(page.getByRole('button', { name: 'Друкувати набір' })).toBeEnabled();

    await context.setOffline(true);
    blocked = false;
    await context.setOffline(false);
    await expect(note).toBeEmpty();
    await expect(hint).toBeVisible();
    await expect(cards.nth(1).locator('img')).toBeVisible();
    await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
    expect(await top()).toBeCloseTo(before, 0);
  });
}
