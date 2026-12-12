import { expect, horizontalOverflow, test } from './fixtures';

test.describe('first-visit welcome and /about', () => {
  test('first visit shows the welcome hero; dismissing hides it and survives reload', async ({
    page,
  }) => {
    await page.goto('/');
    const hero = page.locator('app-welcome-hero');
    await expect(hero).toBeVisible();
    await expect(hero.getByRole('button', { name: /Створити дошку/ })).toBeVisible();
    await expect(hero.getByRole('button', { name: /Взяти готовий шаблон/ })).toBeVisible();
    await expect(hero.getByRole('link', { name: /Надрукувати картки/ })).toHaveAttribute(
      'href',
      '/sets',
    );
    await expect(hero.locator('app-template-illustration')).toHaveCount(4);
    await expect(hero).toContainText('Усе зберігається лише у вашому браузері — без реєстрації');
    await expect(hero.getByRole('link', { name: 'Резервна копія' })).toHaveAttribute(
      'href',
      '/settings#backup',
    );

    await hero.getByRole('button', { name: /Взяти готовий шаблон/ }).click();
    await expect(page.getByRole('heading', { name: 'Готові шаблони' })).toBeInViewport();

    await hero.getByRole('button', { name: 'Сховати привітання' }).click();
    await expect(hero).toBeHidden();

    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: 'Мої дошки' })).toBeVisible();
    await expect(hero).toHaveCount(0);
  });

  test('creating a board hides the welcome hero on return to the library', async ({ page }) => {
    await page.goto('/');
    const hero = page.locator('app-welcome-hero');
    await expect(hero).toBeVisible();

    await page.getByRole('button', { name: /Спочатку → Потім/ }).click();
    await page.waitForURL(/\/board\/[^/]+\/edit$/);
    await expect(page.getByText('✓ Збережено')).toBeVisible();

    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Збережені дошки' })).toBeVisible();
    await expect(page.locator('app-board-card').first()).toBeVisible();
    await expect(hero).toHaveCount(0);
  });

  test('/about renders with «Про проєкт» route title and footer links to it', async ({ page }) => {
    await page.goto('/');
    const footer = page.locator('footer.app-footer');
    await expect(footer).toBeVisible();
    await expect(footer).toContainText('ARASAAC');

    await footer.getByRole('link', { name: 'Про проєкт' }).click();
    await page.waitForURL('**/about');
    await expect(page).toHaveTitle(/Про проєкт/);
    await expect(page.getByRole('heading', { level: 1, name: 'Про проєкт' })).toBeVisible();
    await expect(page.locator('main')).toContainText('Sergio Palao');
    await expect(page.locator('main')).toContainText('CC BY-NC-SA 4.0');
    await expect(page.locator('main')).toContainText('На початковий екран');
    await expect(page.locator('main')).toContainText('Фактичний розмір / 100%');
    await expect(page.locator('main')).toContainText('Зворотний зв’язок: незабаром');
  });

  test('footer is hidden in print, running timer, and board show mode', async ({ page }) => {
    await page.goto('/about');
    const footer = page.locator('footer.app-footer');
    await expect(footer).toBeVisible();

    await page.emulateMedia({ media: 'print' });
    await expect(footer).toBeHidden();
    await page.emulateMedia({ media: 'screen' });
    await expect(footer).toBeVisible();

    await page.goto('/timer');
    await expect(footer).toBeVisible();
    await page.getByRole('button', { name: 'Запустити таймер' }).click();
    await expect(page.getByRole('dialog', { name: /Таймер/ })).toBeVisible();
    await expect(footer).toBeHidden();

    await page.goto('/');
    await page.getByRole('button', { name: /Спочатку → Потім/ }).click();
    await page.waitForURL(/\/board\/[^/]+\/edit$/);
    await expect(page.getByText('✓ Збережено')).toBeVisible();
    await page.goto(new URL(page.url()).pathname.replace('/edit', '/show'));
    await expect(page.locator('app-show-board dialog')).toBeVisible();
    await expect(footer).toBeHidden();
  });

  for (const width of [320, 390, 768, 1280]) {
    test.describe(`no horizontal overflow at ${width}px`, () => {
      test.use({ viewport: { width, height: 800 } });

      for (const [label, url, heading] of [
        ['home with welcome', '/', 'Мої дошки'],
        ['about', '/about', 'Про проєкт'],
      ] as const) {
        test(label, async ({ page }) => {
          await page.goto(url);
          await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
          if (url === '/') {
            await expect(page.locator('app-welcome-hero')).toBeVisible();
          }
          expect(await horizontalOverflow(page)).toBe(0);
          expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
        });
      }
    });
  }
});
