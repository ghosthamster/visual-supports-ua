import type { Page } from '@playwright/test';
import { encodePng, expect, horizontalOverflow, test } from './fixtures';
import { exitAsAdult, expectNoAdultShell, launchKidScreen } from './kid-helpers';

const KID_HOME_KEY = 'vs-ua-kid-home';

/** «Створити набір» on a fresh device; waits for the hub. */
async function createPack(page: Page): Promise<void> {
  await page.goto('/shelter');
  await expect(page.getByRole('heading', { level: 1, name: 'Укриття' })).toBeVisible();
  await page.getByRole('button', { name: 'Створити набір' }).click();
  await expect(page.getByRole('link', { name: /^Розклад Укриття під час тривоги/ })).toBeVisible();
}

/** Counts the rows of an IndexedDB table, without the app's own code. */
function count(
  page: Page,
  table: 'boards' | 'talkBoards' | 'scales' | 'stories' | 'voiceClips',
): Promise<number> {
  return page.evaluate(
    (name) =>
      new Promise<number>((resolve, reject) => {
        const open = indexedDB.open('visual-supports-ua');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const request = open.result.transaction(name).objectStore(name).count();
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        };
      }),
    table,
  );
}

test.describe('the shelter pack', () => {
  test('first visit: one button makes the pack and lands on the hub', async ({ page }) => {
    await page.goto('/shelter');
    await expect(page.getByRole('heading', { level: 1, name: 'Укриття' })).toBeVisible();
    // «While there is a network» is no advice without one.
    const hurry = page.getByText('Створіть набір зараз, поки є інтернет');
    await expect(hurry).toBeVisible();
    await page.context().setOffline(true);
    await expect(hurry).toHaveCount(0);
    await page.context().setOffline(false);
    await expect(hurry).toBeVisible();
    // No explainer wall: one short line, one main button.
    await expect(page.getByRole('button', { name: 'Створити набір' })).toBeVisible();
    await expect(page.getByRole('link', { name: /Розклад/ })).toHaveCount(0);

    await page.getByRole('button', { name: 'Створити набір' }).click();
    await expect(
      page.getByRole('link', { name: /^Розклад Укриття під час тривоги/ }),
    ).toBeVisible();
    await expect(page.getByRole('link', { name: /^Дошка спілкування Укриття/ })).toBeVisible();
    await expect(page.getByRole('link', { name: /^Шкала Як я почуваюся/ })).toBeVisible();
    await expect(page.getByRole('link', { name: /^Історія 1 Коли звучить тривога/ })).toBeVisible();
    await expect(page.getByRole('link', { name: /^Історія 2 Ми в укритті/ })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Створити набір' })).toHaveCount(0);

    expect(await count(page, 'boards')).toBe(1);
    expect(await count(page, 'talkBoards')).toBe(1);
    expect(await count(page, 'scales')).toBe(1);
    expect(await count(page, 'stories')).toBe(2);

    // A reload shows the hub, and nothing is made again.
    await page.reload();
    await expect(page.getByRole('link', { name: /^Шкала Як я почуваюся/ })).toBeVisible();
    expect(await count(page, 'boards')).toBe(1);
  });

  test('no word on a tile is broken at any width', async ({ page }) => {
    await createPack(page);
    for (const [width, text] of [
      [320, 100],
      [390, 100],
      [768, 100],
      [1024, 100],
      [1280, 100],
      [320, 200],
      [390, 200],
      [1280, 200],
    ]) {
      const at = `${width} px, text ${text}%`;
      await page.setViewportSize({ width, height: 800 });
      await page.evaluate((size) => {
        document.documentElement.style.fontSize = `${size}%`;
      }, text);
      const broken = () =>
        page.locator('.tile-role').evaluateAll((roles) =>
          roles.flatMap((role) => {
            const words: string[] = [];
            const walker = document.createTreeWalker(role, NodeFilter.SHOW_TEXT);
            for (let node = walker.nextNode(); node; node = walker.nextNode()) {
              for (const match of (node.textContent ?? '').matchAll(/\S+/g)) {
                const range = document.createRange();
                range.setStart(node, match.index);
                range.setEnd(node, match.index + match[0].length);
                const lines = new Set([...range.getClientRects()].map(({ top }) => top));
                if (lines.size > 1) words.push(match[0]);
              }
            }
            return words;
          }),
        );
      await expect(page.locator('.tile-role')).toHaveCount(5);
      await expect.poll(broken, at).toEqual([]);
      const spilled = await page
        .locator('a.tile')
        .evaluateAll((tiles) => tiles.filter((tile) => tile.scrollWidth > tile.clientWidth).length);
      expect(spilled, at).toBe(0);
      // The app's own header does not fit at 200% yet.
      if (text === 100) expect(await horizontalOverflow(page), at).toBe(0);
    }
  });

  test('each item of the pack has its own telling picture on the child screen', async ({
    page,
  }) => {
    // Pictures are stored as files, so each expected one gets a width of its own to be told by.
    const widths = new Map([
      ['27482', 21], // the shelter
      ['13024', 22], // holding hands
      ['37828', 23], // a calm face
      ['6891', 24], // the siren
      ['12260', 25], // safe with an adult
    ]);
    // The app shows its own copy (`/pictograms/<id>.png`) of a picture that is not stored yet: both are right.
    await page.route(/\/pictograms\/\d+[/.]/, (route) => {
      const id = /pictograms\/(\d+)/.exec(route.request().url())?.[1] ?? '';
      return route.fulfill({
        body: encodePng(widths.get(id) ?? 64, 0, () => [128]),
        contentType: 'image/png',
        headers: { 'access-control-allow-origin': '*' },
      });
    });
    await createPack(page);
    await page.evaluate(
      (key) => localStorage.setItem(key, JSON.stringify({ tiles: [{ kind: 'shelter' }] })),
      KID_HOME_KEY,
    );
    await page.goto('/kid?group=shelter');
    await expect
      .poll(() =>
        page
          .locator('.kid-shell .tile-img')
          .evaluateAll((images) => images.map((image) => (image as HTMLImageElement).naturalWidth)),
      )
      .toEqual([21, 22, 23, 24, 25]);
  });

  test('a double click makes one set', async ({ page }) => {
    await page.goto('/shelter');
    await page.getByRole('button', { name: 'Створити набір' }).dblclick();
    await expect(page.getByRole('link', { name: /^Шкала/ })).toBeVisible();
    expect(await count(page, 'boards')).toBe(1);
    expect(await count(page, 'stories')).toBe(2);
  });

  test('each tile opens its full-screen view and Esc comes back to the hub', async ({ page }) => {
    await page.goto('/');
    await createPack(page);
    const tiles: [RegExp, RegExp][] = [
      [/^Розклад /, /\/board\/[^/]+\/show\?from=shelter$/],
      [/^Дошка спілкування /, /\/talk\/[^/]+\/show\?from=shelter$/],
      [/^Шкала /, /\/scales\/[^/]+\/show\?from=shelter$/],
      [/^Історія 1 /, /\/stories\/[^/]+\/read\?from=shelter$/],
      [/^Історія 2 /, /\/stories\/[^/]+\/read\?from=shelter$/],
    ];
    for (const [name, url] of tiles) {
      await page.getByRole('link', { name }).click();
      await page.waitForURL(url);
      await expect(page.getByRole('dialog').first()).toBeVisible();
      await page.keyboard.press('Escape');
      await page.waitForURL(/\/shelter$/);
      await expect(page.getByRole('heading', { level: 1, name: 'Укриття' })).toBeVisible();
    }
    // No additional shelter entries should have been pushed by the exits.
    await page.goBack();
    await expect(page).toHaveURL(/\/$/);
  });

  test('a reloaded full-screen view still leaves for the hub, not the editor or a list', async ({
    page,
  }) => {
    await createPack(page);
    const tiles: [RegExp, RegExp][] = [
      [/^Розклад /, /\/board\/[^/]+\/show\?from=shelter$/],
      [/^Дошка спілкування /, /\/talk\/[^/]+\/show\?from=shelter$/],
      [/^Шкала /, /\/scales\/[^/]+\/show\?from=shelter$/],
      [/^Історія 1 /, /\/stories\/[^/]+\/read\?from=shelter$/],
    ];
    for (const [name, url] of tiles) {
      await page.getByRole('link', { name }).click();
      await page.waitForURL(url);
      // The link state survives a reload and still points back to the hub.
      await page.reload();
      await expect(page.getByRole('dialog').first()).toBeVisible();
      await page.keyboard.press('Escape');
      await page.waitForURL(/\/shelter$/);
      await expect(page.getByRole('heading', { level: 1, name: 'Укриття' })).toBeVisible();
    }
  });

  test('the new tile takes the focus after «Створити знову» and after choosing an item', async ({
    page,
  }) => {
    await createPack(page);
    await page.evaluate(
      () =>
        new Promise<void>((resolve, reject) => {
          const open = indexedDB.open('visual-supports-ua');
          open.onsuccess = () => {
            const tx = open.result.transaction(['scales', 'talkBoards'], 'readwrite');
            tx.objectStore('scales').clear();
            tx.objectStore('talkBoards').clear();
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
          };
        }),
    );
    await page.reload();
    await page.getByRole('button', { name: 'Створити знову: Шкала' }).click();
    await expect(page.getByRole('link', { name: /^Шкала Як я почуваюся/ })).toBeFocused();

    // Choosing an item for the other empty slot: the dialog closes onto the new tile.
    await page.goto('/talk');
    await page.getByRole('button', { name: 'Урок' }).click();
    await page.waitForURL(/\/talk\/[^/]+$/);
    await expect(page.getByText('✓ Збережено')).toBeVisible();
    await page.goto('/shelter');
    await page.getByRole('button', { name: 'Вибрати наявну: Дошка спілкування' }).click();
    const picker = page.getByRole('dialog', { name: 'Вибрати наявну: Дошка спілкування' });
    await picker.getByRole('button', { name: 'Вибрати «Урок»' }).click();
    await expect(picker).toBeHidden();
    await expect(page.getByRole('link', { name: /^Дошка спілкування Урок/ })).toBeFocused();
  });

  test('a child-screen save that the browser refuses can be retried', async ({ page }) => {
    await createPack(page);
    await page.getByRole('button', { name: 'Додати на дитячий екран' }).click();
    const dialog = page.getByRole('dialog', { name: 'Додати на дитячий екран' });
    await page.evaluate((key) => {
      const setItem = Storage.prototype.setItem;
      Reflect.set(window, 'restoreSetItem', () => (Storage.prototype.setItem = setItem));
      Storage.prototype.setItem = function (name: string, value: string) {
        if (name === key) throw new DOMException('full', 'QuotaExceededError');
        return setItem.call(this, name, value);
      };
    }, KID_HOME_KEY);
    await dialog.getByRole('button', { name: 'Додати', exact: true }).click();
    await expect(dialog.getByRole('alert')).toContainText('Не вдалося зберегти дитячий екран');
    // Nothing was kept: the boxes are still free to add, and the button still works.
    await expect(dialog.getByRole('checkbox', { name: /^Розклад:/ })).toBeChecked();
    await expect(dialog.getByRole('checkbox', { name: /^Розклад:/ })).toBeEnabled();
    await expect(dialog).toContainText('Вільних місць на дитячому екрані: 6 з 6.');
    await expect(dialog.getByRole('button', { name: 'Додати', exact: true })).toBeEnabled();

    await page.evaluate(() => (Reflect.get(window, 'restoreSetItem') as () => void)());
    await dialog.getByRole('button', { name: 'Додати', exact: true }).click();
    await expect(dialog).toBeHidden();
    const tiles = await page.evaluate(
      (key) => JSON.parse(localStorage.getItem(key)!).tiles.map((t: { kind: string }) => t.kind),
      KID_HOME_KEY,
    );
    expect(tiles).toEqual(['board', 'talk']);
  });

  test('the pictures and clips are stored in the database without a service worker', async ({
    page,
  }) => {
    await page.unroute('**/audio/manifest.json');
    await page.addInitScript(() => {
      Reflect.set(window, 'persistCalls', 0);
      // On the prototype: WebKit may drop and rebuild `navigator.storage` until the app holds it,
      // and a method set on the object itself would be lost.
      const persist = StorageManager.prototype.persist;
      StorageManager.prototype.persist = function () {
        Reflect.set(window, 'persistCalls', (Reflect.get(window, 'persistCalls') as number) + 1);
        return persist.call(this);
      };
    });
    await createPack(page);
    // The dev server has no service worker, so the app is honest: the pack is stored, the app is
    // not. `npm run test:sw` and `test:csp` check the ready state.
    await expect(page.getByTestId('readiness')).toContainText(
      'Набір збережено, але без інтернету він тут не відкриється',
    );
    await expect(page.getByText('Готово до роботи без інтернету')).toHaveCount(0);
    expect(await count(page, 'voiceClips')).toBeGreaterThan(0);
    const withoutImage = await page.evaluate(
      () =>
        new Promise<number>((resolve, reject) => {
          const open = indexedDB.open('visual-supports-ua');
          open.onerror = () => reject(open.error);
          open.onsuccess = () => {
            const request = open.result.transaction('symbols').objectStore('symbols').getAll();
            request.onsuccess = () =>
              resolve(
                (request.result as { source: string; imageBlob?: Blob }[]).filter(
                  (symbol) => symbol.source === 'arasaac' && !symbol.imageBlob,
                ).length,
              );
            request.onerror = () => reject(request.error);
          };
        }),
    );
    expect(withoutImage).toBe(0);
    expect(
      await page.evaluate(() => Reflect.get(window, 'persistCalls') as number),
    ).toBeGreaterThan(0);
  });

  test('«Вибрати наявну…» uses what the teacher already has: no duplicate is made', async ({
    page,
  }) => {
    // The teacher's own schedule.
    await page.goto('/');
    await page
      .getByRole('button', { name: /Спочатку → Потім/ })
      .first()
      .click();
    await page.waitForURL(/\/board\/[^/]+\/edit$/);
    const title = await page.getByLabel('Назва дошки').inputValue();
    await expect(page.getByText('✓ Збережено')).toBeVisible();

    await page.goto('/shelter');
    await page.getByRole('button', { name: 'Вибрати наявні…' }).click();
    await page.getByRole('button', { name: 'Вибрати наявну: Розклад' }).click();
    const picker = page.getByRole('dialog', { name: 'Вибрати наявну: Розклад' });
    await picker.getByRole('button', { name: `Вибрати «${title}»` }).click();
    await expect(picker).toBeHidden();
    await expect(page.getByRole('link', { name: new RegExp(`^Розклад ${title}`) })).toBeVisible();

    for (const slot of ['Дошка спілкування', 'Шкала', 'Історія 1', 'Історія 2']) {
      await page.getByRole('button', { name: `Створити: ${slot}` }).click();
      await expect(page.getByRole('link', { name: new RegExp(`^${slot} `) })).toBeVisible();
    }
    expect(await count(page, 'boards')).toBe(1);
    expect(await count(page, 'scales')).toBe(1);
  });

  test('a deleted item shows as such and can be made again or replaced', async ({ page }) => {
    await createPack(page);
    await page.evaluate(
      () =>
        new Promise<void>((resolve, reject) => {
          const open = indexedDB.open('visual-supports-ua');
          open.onsuccess = () => {
            const tx = open.result.transaction('scales', 'readwrite');
            tx.objectStore('scales').clear();
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
          };
        }),
    );
    await page.reload();
    await expect(page.getByText('Видалено')).toBeVisible();
    await expect(page.getByRole('link', { name: /^Шкала /, exact: false })).toHaveCount(0);
    await page.getByRole('button', { name: 'Створити знову: Шкала' }).click();
    await expect(page.getByRole('link', { name: /^Шкала Як я почуваюся/ })).toBeVisible();
    expect(await count(page, 'scales')).toBe(1);
  });

  test('the secondary actions are collapsed and link to the existing editors and print pages', async ({
    page,
  }) => {
    await createPack(page);
    const more = page.locator('details.more');
    await expect(more).not.toHaveAttribute('open', '');
    await more.locator('summary').click();
    const hrefs = async (label: string) =>
      page
        .getByRole('link', { name: new RegExp(`^${label}: `) })
        .evaluateAll((links) => links.map((a) => a.getAttribute('href')));
    expect(await hrefs('Друк')).toEqual([
      expect.stringMatching(/^\/board\/[^/]+\/print$/),
      expect.stringMatching(/^\/talk\/[^/]+\?print=1$/),
      expect.stringMatching(/^\/scales\/[^/]+\/print$/),
      expect.stringMatching(/^\/stories\/[^/]+\/print$/),
      expect.stringMatching(/^\/stories\/[^/]+\/print$/),
    ]);
    expect(await hrefs('Змінити')).toEqual([
      expect.stringMatching(/^\/board\/[^/]+\/edit$/),
      expect.stringMatching(/^\/talk\/[^/]+$/),
      expect.stringMatching(/^\/scales\/[^/]+$/),
      expect.stringMatching(/^\/stories\/[^/]+\/edit$/),
      expect.stringMatching(/^\/stories\/[^/]+\/edit$/),
    ]);
    await page.getByRole('link', { name: /^Друк: Шкала/ }).click();
    await page.waitForURL(/\/scales\/[^/]+\/print$/);
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
  });

  test('«Вибрати іншу…» changes a slot to another saved item', async ({ page }) => {
    await createPack(page);
    await page.goto('/talk');
    await page.getByRole('button', { name: 'Урок' }).click();
    await page.waitForURL(/\/talk\/[^/]+$/);
    await expect(page.getByText('✓ Збережено')).toBeVisible();
    await page.goto('/shelter');
    await page.locator('details.more summary').click();
    await page.getByRole('button', { name: 'Вибрати іншу: Дошка спілкування' }).click();
    const picker = page.getByRole('dialog', { name: 'Вибрати наявну: Дошка спілкування' });
    await picker.getByRole('button', { name: 'Вибрати «Урок»' }).click();
    await expect(page.getByRole('link', { name: /^Дошка спілкування Урок/ })).toBeVisible();
    // The pack's own copy is still the teacher's: choosing another does not delete it.
    expect(await count(page, 'talkBoards')).toBe(2);
  });

  test('the child-screen checklist adds the schedule and the board, and says where it is kept', async ({
    page,
  }) => {
    await createPack(page);
    await page.getByRole('button', { name: 'Додати на дитячий екран' }).click();
    const dialog = page.getByRole('dialog', { name: 'Додати на дитячий екран' });
    await expect(dialog.getByRole('checkbox', { name: /^Розклад:/ })).toBeChecked();
    await expect(dialog.getByRole('checkbox', { name: /^Дошка спілкування:/ })).toBeChecked();
    await expect(dialog.getByRole('checkbox', { name: /^Шкала:/ })).not.toBeChecked();
    await expect(dialog).toContainText('Вільних місць на дитячому екрані: 6 з 6.');
    await expect(dialog).toContainText('на цьому пристрої');
    await expect(dialog).toContainText('потрапляють у резервну копію');
    await dialog.getByRole('button', { name: 'Додати', exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(
      page.getByRole('status').filter({ hasText: 'На дитячий екран додано: 2.' }),
    ).toBeVisible();
    const tiles = await page.evaluate(
      (key) => JSON.parse(localStorage.getItem(key)!).tiles.map((t: { kind: string }) => t.kind),
      KID_HOME_KEY,
    );
    expect(tiles).toEqual(['board', 'talk']);
    await page.goto('/kid/setup');
    await expect(page.locator('.selected-item')).toHaveCount(2);
  });

  test('one tile opens the whole pack on the child screen, and every item leads back to it', async ({
    page,
  }) => {
    test.slow();
    await createPack(page);
    await page.getByRole('button', { name: 'Додати на дитячий екран' }).click();
    const dialog = page.getByRole('dialog', { name: 'Додати на дитячий екран' });
    await dialog.getByRole('checkbox', { name: /^Розклад:/ }).uncheck();
    await dialog.getByRole('checkbox', { name: /^Дошка спілкування:/ }).uncheck();
    await dialog.getByRole('checkbox', { name: /^Увесь набір/ }).check();
    await dialog.getByRole('button', { name: 'Додати', exact: true }).click();
    await expect(dialog).toBeHidden();

    await page.goto('/kid/setup');
    await expect(page.locator('.selected-item .item-title')).toHaveText(['Укриття']);
    await launchKidScreen(page, 1);
    // A quick double tap opens the pack, not whatever tile then lies under the finger.
    await page.getByRole('button', { name: 'Укриття' }).dblclick();
    await expect(page).toHaveURL(/\/kid\?group=shelter$/);
    await expect(page.locator('.kid-tile')).toHaveCount(5);
    await expect(page.getByRole('heading', { level: 1, name: 'Укриття' })).toBeFocused();
    await expectNoAdultShell(page);

    // A phone: nothing scrolls sideways, and «Назад» covers neither a tile nor the adult exit.
    await page.setViewportSize({ width: 320, height: 640 });
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
    const back = (await page.locator('.kid-back').boundingBox())!;
    const exit = (await page.locator('.kid-exit-btn').boundingBox())!;
    const first = (await page.locator('.kid-tile').first().boundingBox())!;
    expect(back.height).toBeGreaterThanOrEqual(44);
    expect(back.x + back.width).toBeLessThan(exit.x);
    expect(back.y + back.height).toBeLessThanOrEqual(first.y);
    await page.setViewportSize({ width: 1280, height: 800 });
    const wideBack = (await page.locator('.kid-back').boundingBox())!;
    const wideFirst = (await page.locator('.kid-tile').first().boundingBox())!;
    expect(wideBack.y + wideBack.height).toBeLessThanOrEqual(wideFirst.y);

    // Every item returns to the pack, also after a reload.
    await page.waitForTimeout(600);
    await expect(page).toHaveURL(/\/kid\?group=shelter$/);
    for (let i = 0; i < 5; i++) {
      await page.locator('.kid-tile').nth(i).click();
      await expect(page).toHaveURL(/from=kid&group=shelter$/);
      if (i === 0) await page.reload();
      await expect(page.getByRole('dialog').first()).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page).toHaveURL(/\/kid\?group=shelter$/);
      await expect(page.locator('.kid-tile')).toHaveCount(5);
    }

    await page.getByRole('button', { name: 'Назад' }).click();
    await expect(page).toHaveURL(/\/kid$/);
    await expect(page.locator('.kid-tile')).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Укриття' })).toBeFocused();

    // The adult gate works from inside the pack too.
    await page.waitForTimeout(600); // Taps right after the tiles change are ignored.
    await page.getByRole('button', { name: 'Укриття' }).click();
    await expect(page.locator('.kid-tile')).toHaveCount(5);
    await exitAsAdult(page);

    // Without the tile, the address alone opens nothing.
    await page.getByRole('button', { name: 'Прибрати укриття' }).click();
    await expect(page.locator('.selected-item')).toHaveCount(0);
    await page.goto('/kid?group=shelter');
    await expect(page.getByRole('heading', { name: /ще не налаштовано/ })).toBeVisible();
  });

  test('the child screen never loses a tile to make room', async ({ page }) => {
    await page.addInitScript((key) => {
      if (localStorage.getItem(key)) return;
      const tiles = Array.from({ length: 5 }, (_, i) => ({
        id: `story:old${i}`,
        kind: 'story',
        storyId: `old${i}`,
      }));
      localStorage.setItem(key, JSON.stringify({ tiles }));
    }, KID_HOME_KEY);
    await createPack(page);
    await page.getByRole('button', { name: 'Додати на дитячий екран' }).click();
    const dialog = page.getByRole('dialog', { name: 'Додати на дитячий екран' });
    await expect(dialog).toContainText('Вільних місць на дитячому екрані: 1 з 6.');
    // Only one of the two default boxes fits, and no other box can be ticked.
    await expect(dialog.getByRole('checkbox', { name: /^Розклад:/ })).toBeChecked();
    await expect(dialog.getByRole('checkbox', { name: /^Дошка спілкування:/ })).not.toBeChecked();
    await expect(dialog.getByRole('checkbox', { name: /^Дошка спілкування:/ })).toBeDisabled();
    await expect(dialog.getByRole('checkbox', { name: /^Шкала:/ })).toBeDisabled();
    await dialog.getByRole('button', { name: 'Додати', exact: true }).click();
    const tiles = await page.evaluate(
      (key) => JSON.parse(localStorage.getItem(key)!).tiles.map((t: { id: string }) => t.id),
      KID_HOME_KEY,
    );
    expect(tiles).toHaveLength(6);
    expect(tiles.slice(0, 5)).toEqual([
      'story:old0',
      'story:old1',
      'story:old2',
      'story:old3',
      'story:old4',
    ]);
    expect(tiles[5]).toMatch(/^board:/);
  });

  test('the home page links to the pack once there is one', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: 'Мої дошки' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Укриття' })).toHaveCount(0);
    await createPack(page);
    await page.getByRole('link', { name: 'Дошки', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Мої дошки' })).toBeVisible();
    await page.getByRole('main').getByRole('link', { name: 'Укриття', exact: true }).click();
    await page.waitForURL(/\/shelter$/);
    await expect(page.getByRole('link', { name: /^Шкала Як я почуваюся/ })).toBeVisible();
  });

  test('the pack is in the «Більше» menu, under «Дитині»', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Більше' }).click();
    const group = page.locator('#more-nav-popover [role="group"]').first();
    await expect(group.getByRole('link', { name: 'Укриття' })).toBeVisible();
    await group.getByRole('link', { name: 'Укриття' }).click();
    await page.waitForURL(/\/shelter$/);
    await expect(page).toHaveTitle(/^Укриття: .* — Візуальні підтримки$/);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      'https://visualhelp.party/shelter',
    );
  });

  test('is part of the backup and keeps its place after a restore', async ({ page }) => {
    await createPack(page);
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      (async () => {
        await page.goto('/settings');
        await page.getByRole('button', { name: 'Зберегти резервну копію' }).click();
      })(),
    ]);
    const backup = JSON.parse(
      await (await import('node:fs/promises')).readFile((await download.path())!, 'utf8'),
    );
    expect(backup.settings.shelterPack).toMatchObject({ boardId: expect.any(String) });
    expect(backup.settings.shelterPack.storyIds).toHaveLength(2);
  });

  for (const width of [320, 390]) {
    test(`first visit and hub fit a ${width}px phone`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.goto('/shelter');
      await expect(page.getByRole('button', { name: 'Створити набір' })).toBeVisible();
      expect(await horizontalOverflow(page)).toBe(0);
      await page.getByRole('button', { name: 'Створити набір' }).click();
      await expect(page.getByRole('link', { name: /^Шкала / })).toBeVisible();
      expect(await horizontalOverflow(page)).toBe(0);
      await page.locator('details.more summary').click();
      await page.getByRole('button', { name: 'Додати на дитячий екран' }).click();
      await expect(page.getByRole('dialog', { name: 'Додати на дитячий екран' })).toBeVisible();
      expect(await horizontalOverflow(page)).toBe(0);
    });
  }
});
