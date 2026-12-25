// The teacher's changes of a ready card set when the browser has no room to keep them.
import AxeBuilder from '@axe-core/playwright';
import { expect, expectInsideViewport, horizontalOverflow, test } from './fixtures';

for (const [width, height] of [
  [320, 568],
  [1024, 768],
]) {
  test(`${width}×${height}: a change that is not kept is said beside it`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.addInitScript(() => {
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key: string, value: string) {
        if (value.includes('"off":[') && !sessionStorage.getItem('room')) {
          throw new DOMException('full', 'QuotaExceededError');
        }
        set.call(this, key, value);
      };
    });
    await page.goto('/sets/requests');
    const cards = page.locator('.card-tile');
    await expect(cards).toHaveCount(12);
    const error = page.locator('.save-error');
    await expect(error).toHaveCount(0);

    const card = cards.nth(4);
    await card.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    const before = await card.boundingBox();
    await card.click();
    await expect(error).toContainText('у сховищі браузера закінчилося місце');
    await expectInsideViewport(page, error);
    expect((await card.boundingBox())!.y).toBeCloseTo(before!.y, 0);
    expect(await horizontalOverflow(page)).toBe(0);
    // Above the navigation at the bottom of a phone, not under it.
    const covered = await error.evaluate((el) => {
      const { left, bottom } = el.getBoundingClientRect();
      return !el.contains(document.elementFromPoint(left + 20, bottom - 4));
    });
    expect(covered).toBe(false);
    const { violations } = await new AxeBuilder({ page }).include('.set-detail-page').analyze();
    expect(violations.filter(({ impact }) => /serious|critical/.test(impact ?? ''))).toEqual([]);

    // The page goes on working, and the message leaves once a change is kept.
    await expect(card).toHaveAttribute('aria-pressed', 'false');
    await page.evaluate(() => sessionStorage.setItem('room', '1'));
    await cards.nth(5).click();
    await expect(error).toHaveCount(0);
    await page.reload();
    await expect(page.locator('.card-tile[aria-pressed="false"]')).toHaveCount(2);
  });
}
