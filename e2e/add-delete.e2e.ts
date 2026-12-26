import type { Locator, Page } from '@playwright/test';
import type { AppDb } from '../src/app/core/db';
import { findIntegrityViolations } from '../src/app/core/testing/integrity';
import type { BrowserContext } from '@playwright/test';
import { COLOUR_PNG, expect, mockArasaac, test as base } from './fixtures';
import {
  addAllTiles,
  exitAsAdult,
  expectNoAdultShell,
  launchKidScreen,
  seedThreeSupports,
} from './kid-helpers';

/**
 * Add / duplicate / delete abuse flows.
 *
 * Confirmed bugs are kept as `knownBug()` tests whose title starts with `[E-n]`: they pass while
 * the bug exists and start failing (so somebody notices) once it is fixed. Remove the `knownBug()`
 * line together with the fix. `E2E_SHOW_BUGS=1 npx playwright test e2e/add-delete.e2e.ts` runs
 * them as ordinary tests, so the failing assertion of each bug is shown.
 */
function knownBug(): void {
  if (!process.env['E2E_SHOW_BUGS']) test.fail();
}

/** Firefox reports a font whose download ended because the page was left (NS_BINDING_ABORTED). */
const CANCELLED_FONT = /downloadable font: download failed .* status=2152398850 /;

/** The same for a lazy chunk: its error is silent, but only once the page is being left. */
function ignoreCancelledChunks(): void {
  let leaving = false;
  window.addEventListener('beforeunload', () => (leaving = true));
  const report = console.error;
  console.error = (...args: unknown[]) => {
    const cancelled = args.some(
      (arg) =>
        arg instanceof TypeError &&
        arg.message.startsWith('error loading dynamically imported module'),
    );
    if (!leaving || !cancelled) report(...args);
  };
}

/** Every console error and uncaught exception of every page in the test fails the test. */
const test = base.extend<{ pageErrors: string[] }>({
  pageErrors: [
    async ({ page, context, browserName }, use) => {
      const errors: string[] = [];
      const watch = (watched: Page) => {
        watched.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
        watched.on('console', (message) => {
          // The shared fixture answers the voice manifest with 404 on purpose.
          if (message.type() !== 'error' || message.location().url.endsWith('/manifest.json'))
            return;
          if (browserName === 'firefox' && CANCELLED_FONT.test(message.text())) return;
          errors.push(`console.error: ${message.text()}`);
        });
      };
      context.pages().forEach(watch);
      context.on('page', watch);
      if (browserName === 'firefox') await context.addInitScript(ignoreCancelledChunks);
      await use(errors);
      expect(errors, 'console errors and uncaught exceptions').toEqual([]);
    },
    { auto: true },
  ],
});

// ---------------------------------------------------------------------------------------------
// Database helpers
// ---------------------------------------------------------------------------------------------

const STORES = [
  'symbols',
  'boards',
  'stories',
  'talkBoards',
  'scales',
  'childProfiles',
  'settings',
  'recordings',
  'passports',
  'keyringSets',
  'worksheets',
] as const;
type StoreName = (typeof STORES)[number];
type Dump = Record<StoreName, any[]>;

/** Reads every table of the app database (blobs are replaced by their size). */
async function dumpDb(page: Page): Promise<Dump> {
  return page.evaluate(
    (names) =>
      new Promise<Dump>((resolve, reject) => {
        const open = indexedDB.open('visual-supports-ua');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const out: Record<string, unknown[]> = {};
          const tx = db.transaction(names.filter((name) => db.objectStoreNames.contains(name)));
          for (const name of tx.objectStoreNames) {
            tx.objectStore(name).getAll().onsuccess = (event) => {
              out[name] = (event.target as IDBRequest<Record<string, unknown>[]>).result.map(
                (row) =>
                  Object.fromEntries(
                    Object.entries(row).map(([key, value]) => [
                      key,
                      value instanceof Blob ? `blob:${value.size}` : value,
                    ]),
                  ),
              );
            };
          }
          tx.oncomplete = () => {
            db.close();
            resolve(out as Dump);
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    [...STORES],
  );
}

async function count(page: Page, store: StoreName): Promise<number> {
  return (await dumpDb(page))[store].length;
}

/** The shared referential-integrity check, run against what is really stored in the browser. */
async function integrity(page: Page, options: { allowOrphanRecordings?: boolean } = {}) {
  const dump = await dumpDb(page);
  const fake = Object.fromEntries(
    STORES.map((name) => [name, { toArray: async () => dump[name] }]),
  ) as unknown as AppDb;
  return findIntegrityViolations(fake, options);
}

async function expectIntegrity(page: Page, options: { allowOrphanRecordings?: boolean } = {}) {
  expect(await integrity(page, options), 'database integrity').toEqual([]);
}

/** A name of what has keyboard focus, or `body` when focus was lost. */
async function focusedName(page: Page): Promise<string> {
  return page.evaluate(() => {
    const el = document.activeElement;
    if (!el || el === document.body || el === document.documentElement) return 'body';
    return `${el.tagName.toLowerCase()}:${el.getAttribute('aria-label') ?? el.textContent?.trim().slice(0, 40) ?? ''}`;
  });
}

/** Text of every live region that currently says something. */
async function liveText(page: Page): Promise<string> {
  return page.evaluate(() =>
    [...document.querySelectorAll('[role="status"], [role="alert"], [aria-live]')]
      .map((el) => el.textContent?.trim() ?? '')
      .filter(Boolean)
      .join(' | '),
  );
}

/** The status line a list page announces deletes in. */
const statusRegion = (page: Page): Locator => page.locator('.status-note[role="status"]');

/** True when the element is not removed from the accessibility tree (no `display: none`). */
async function inAccessibilityTree(locator: Locator): Promise<boolean> {
  return locator.evaluate(
    (el) =>
      getComputedStyle(el).display !== 'none' &&
      el.checkVisibility({ visibilityProperty: true, contentVisibilityAuto: true }),
  );
}

// ---------------------------------------------------------------------------------------------
// The six list sections, driven only through the UI
// ---------------------------------------------------------------------------------------------

interface Section {
  kind: 'board' | 'story' | 'talk' | 'scale' | 'passport' | 'keyring';
  /** Plural, for test titles. */
  label: string;
  list: string;
  store: StoreName;
  /** Input in the editor that holds the title (the way to make an edit). */
  titleField: (page: Page) => Locator;
  /** Creates a blank item from the list page and leaves the page on its editor. */
  create: (page: Page) => Promise<string>;
  /** The list entry (card / row) of one item. */
  row: (page: Page, id: string) => Locator;
  /** Asks to delete: opens the confirm dialog. */
  askDelete: (page: Page, id: string) => Promise<void>;
  /** Page URLs that must stop working after the delete. */
  urls: (id: string) => string[];
  duplicate?: (page: Page, id: string) => Promise<void>;
}

async function idAfterCreate(page: Page, pattern: RegExp): Promise<string> {
  await page.waitForURL(pattern);
  return pattern.exec(page.url())![1];
}

const SECTIONS: Section[] = [
  {
    kind: 'board',
    label: 'boards',
    list: '/',
    store: 'boards',
    titleField: (page) => page.getByLabel('Назва дошки'),
    create: async (page) => {
      await page.goto('/');
      await page
        .getByRole('button', { name: /Спочатку → Потім/ })
        .first()
        .click();
      return idAfterCreate(page, /\/board\/([^/]+)\/edit$/);
    },
    row: (page, id) =>
      page.locator('app-board-card', { has: page.locator(`a[href="/board/${id}/edit"]`) }),
    askDelete: async (page, id) => {
      const card = page.locator('app-board-card', {
        has: page.locator(`a[href="/board/${id}/edit"]`),
      });
      await card.getByRole('button', { name: /^Інші дії/ }).click();
      await card.getByRole('button', { name: 'Видалити', exact: true }).click();
    },
    urls: (id) => [`/board/${id}/edit`, `/board/${id}/show`, `/board/${id}/print`],
    duplicate: async (page, id) => {
      const card = page.locator('app-board-card', {
        has: page.locator(`a[href="/board/${id}/edit"]`),
      });
      await card.getByRole('button', { name: /^Інші дії/ }).click();
      await card.getByRole('button', { name: 'Дублювати' }).click();
    },
  },
  {
    kind: 'story',
    label: 'stories',
    list: '/stories',
    store: 'stories',
    titleField: (page) => page.getByLabel('Назва історії'),
    create: async (page) => {
      await page.goto('/stories');
      await page.getByRole('button', { name: '+ Нова історія' }).click();
      return idAfterCreate(page, /\/stories\/([^/]+)\/edit$/);
    },
    row: (page, id) =>
      page.locator('app-story-card', { has: page.locator(`a[href="/stories/${id}/edit"]`) }),
    askDelete: async (page, id) => {
      const card = page.locator('app-story-card', {
        has: page.locator(`a[href="/stories/${id}/edit"]`),
      });
      await card.getByRole('button', { name: /^Інші дії/ }).click();
      await card.getByRole('button', { name: 'Видалити', exact: true }).click();
    },
    urls: (id) => [`/stories/${id}/edit`, `/stories/${id}/read`, `/stories/${id}/print`],
    duplicate: async (page, id) => {
      const card = page.locator('app-story-card', {
        has: page.locator(`a[href="/stories/${id}/edit"]`),
      });
      await card.getByRole('button', { name: /^Інші дії/ }).click();
      await card.getByRole('button', { name: 'Дублювати' }).click();
    },
  },
  {
    kind: 'talk',
    label: 'talk boards',
    list: '/talk',
    store: 'talkBoards',
    titleField: (page) => page.getByLabel('Назва дошки'),
    create: async (page) => {
      await page.goto('/talk');
      await page.getByRole('button', { name: '+ Порожня дошка' }).click();
      return idAfterCreate(page, /\/talk\/([^/]+)$/);
    },
    row: (page, id) => page.locator('.saved', { has: page.locator(`a[href="/talk/${id}"]`) }),
    askDelete: async (page, id) => {
      await page
        .locator('.saved', { has: page.locator(`a[href="/talk/${id}"]`) })
        .getByRole('button', { name: /^Видалити/ })
        .click();
    },
    urls: (id) => [`/talk/${id}`, `/talk/${id}/show`],
    duplicate: async (page, id) => {
      await page
        .locator('.saved', { has: page.locator(`a[href="/talk/${id}"]`) })
        .getByRole('button', { name: /^Дублювати дошку/ })
        .click();
    },
  },
  {
    kind: 'scale',
    label: 'scales',
    list: '/scales',
    store: 'scales',
    titleField: (page) => page.getByLabel('Назва шкали'),
    create: async (page) => {
      await page.goto('/scales');
      await page.getByRole('button', { name: '+ Порожня шкала' }).click();
      return idAfterCreate(page, /\/scales\/([^/]+)$/);
    },
    row: (page, id) =>
      page.locator('.saved-card', { has: page.locator(`a[href="/scales/${id}"]`) }),
    askDelete: async (page, id) => {
      await page
        .locator('.saved-card', { has: page.locator(`a[href="/scales/${id}"]`) })
        .getByRole('button', { name: /^Видалити/ })
        .click();
    },
    urls: (id) => [`/scales/${id}`, `/scales/${id}/show`, `/scales/${id}/print`],
    duplicate: async (page, id) => {
      await page
        .locator('.saved-card', { has: page.locator(`a[href="/scales/${id}"]`) })
        .getByRole('button', { name: /^Дублювати шкалу/ })
        .click();
    },
  },
  {
    kind: 'passport',
    label: 'passports',
    list: '/passports',
    store: 'passports',
    titleField: (page) => page.getByLabel('Ім’я або псевдонім'),
    create: async (page) => {
      await page.goto('/passports');
      await page.getByRole('button', { name: '+ Новий паспорт' }).click();
      return idAfterCreate(page, /\/passports\/([^/]+)$/);
    },
    row: (page, id) =>
      page.locator('article.saved-card', { has: page.locator(`a[href="/passports/${id}"]`) }),
    askDelete: async (page, id) => {
      await page
        .locator('article.saved-card', { has: page.locator(`a[href="/passports/${id}"]`) })
        .getByRole('button', { name: /^Видалити паспорт/ })
        .click();
    },
    urls: (id) => [`/passports/${id}`, `/passports/${id}/view`, `/passports/${id}/print`],
    duplicate: async (page, id) => {
      await page
        .locator('article.saved-card', { has: page.locator(`a[href="/passports/${id}"]`) })
        .getByRole('button', { name: /^Дублювати паспорт/ })
        .click();
    },
  },
  {
    kind: 'keyring',
    label: 'keyring sets',
    list: '/keyrings',
    store: 'keyringSets',
    titleField: (page) => page.getByLabel('Назва набору'),
    create: async (page) => {
      await page.goto('/keyrings');
      await page.getByRole('button', { name: '+ Порожній набір' }).click();
      return idAfterCreate(page, /\/keyrings\/([^/]+)$/);
    },
    row: (page, id) =>
      page.locator('.saved-card', { has: page.locator(`a[href="/keyrings/${id}"]`) }),
    askDelete: async (page, id) => {
      await page
        .locator('.saved-card', { has: page.locator(`a[href="/keyrings/${id}"]`) })
        .getByRole('button', { name: /^Видалити/ })
        .click();
    },
    urls: (id) => [`/keyrings/${id}`, `/keyrings/${id}/show`, `/keyrings/${id}/print`],
    duplicate: async (page, id) => {
      await page
        .locator('.saved-card', { has: page.locator(`a[href="/keyrings/${id}"]`) })
        .getByRole('button', { name: /^Дублювати набір/ })
        .click();
    },
  },
];

/** Confirms (or cancels) the delete the section asked for. */
async function finishDelete(
  page: Page,
  section: Section,
  how: 'confirm' | 'cancel' | 'escape',
): Promise<void> {
  const dialog = page.locator('dialog[open]');
  await expect(dialog).toBeVisible();
  if (how === 'escape') await page.keyboard.press('Escape');
  else {
    await dialog
      .getByRole('button', { name: how === 'confirm' ? 'Видалити' : 'Скасувати', exact: true })
      .click();
  }
  await expect(page.locator('dialog[open]')).toHaveCount(0);
}

async function deleteItem(
  page: Page,
  section: Section,
  id: string,
  how: 'confirm' | 'cancel' | 'escape' = 'confirm',
): Promise<void> {
  await section.askDelete(page, id);
  await finishDelete(page, section, how);
  // Wait for the list to reflect the committed delete before continuing.
  if (how === 'confirm') await expect(section.row(page, id)).toHaveCount(0);
}

// ---------------------------------------------------------------------------------------------
// 1. Add then delete
// ---------------------------------------------------------------------------------------------

for (const section of SECTIONS) {
  test.describe(`${section.label}: add then delete`, () => {
    test('the list updates at once and the database stays consistent', async ({ page }) => {
      const id = await section.create(page);
      await page.goto(section.list);
      await expect(section.row(page, id)).toBeVisible();
      expect(await count(page, section.store)).toBe(1);

      await deleteItem(page, section, id);
      await expect(section.row(page, id)).toHaveCount(0);
      expect(await count(page, section.store)).toBe(0);
      await expectIntegrity(page);
    });
  });
}

// The focused «Видалити» button disappears with its row, so keyboard focus falls back to <body>
// and a keyboard or screen-reader user starts again from the top of the page.
for (const section of SECTIONS) {
  const focus = async (page: Page) => {
    const id = await section.create(page);
    await page.goto(section.list);
    await deleteItem(page, section, id);
    await expect(section.row(page, id)).toHaveCount(0);
    await expect(page.getByRole('heading', { name: /^Збережені / })).toBeFocused();
  };
  const announce = async (page: Page) => {
    const id = await section.create(page);
    await page.goto(section.list);
    // The live region must already be in the accessibility tree when the delete happens, or the
    // first message lands in a region the screen reader never knew about.
    await expect(statusRegion(page)).toHaveCount(1);
    expect(await inAccessibilityTree(statusRegion(page)), 'the empty live region is exposed').toBe(
      true,
    );
    await deleteItem(page, section, id);
    await expect(section.row(page, id)).toHaveCount(0);
    // The message is set on the frame after the text is cleared (so a repeat is announced).
    await expect
      .poll(() => liveText(page), { message: 'a live region announces the delete' })
      .toMatch(/видал/i);
  };
  // Two deletes of items with the same title give the same message twice. A live region only
  // announces a change, so the text has to go away and come back in between.
  const announceTwice = async (page: Page) => {
    const first = await section.create(page);
    const second = await section.create(page);
    await page.goto(section.list);
    await expect(statusRegion(page)).toHaveCount(1);
    await statusRegion(page).evaluate((el) => {
      const log: string[] = [];
      (window as unknown as { __live: string[] }).__live = log;
      new MutationObserver(() => log.push(el.textContent ?? '')).observe(el, {
        childList: true,
        characterData: true,
        subtree: true,
      });
    });
    await deleteItem(page, section, first);
    await expect(statusRegion(page)).toHaveText(/видал/i);
    await deleteItem(page, section, second);
    await expect(section.row(page, second)).toHaveCount(0);
    await expect
      .poll(
        async () => {
          const log = await page.evaluate(() => (window as unknown as { __live: string[] }).__live);
          return log.filter(Boolean).length;
        },
        { message: 'each delete changes the live region text' },
      )
      .toBe(2);
    const log = await page.evaluate(() => (window as unknown as { __live: string[] }).__live);
    const firstAt = log.findIndex(Boolean);
    const secondAt = log.findIndex((text, i) => i > firstAt && !!text);
    expect(log.slice(firstAt + 1, secondAt), 'cleared between the two messages').toContain('');
  };
  test(`[E-1] ${section.label}: focus returns to the saved heading after deleting the last item`, async ({
    page,
  }) => {
    await focus(page);
  });
  test(`${section.label}: two deletes with the same title are each announced`, async ({ page }) => {
    await announceTwice(page);
  });
  if (section.kind === 'passport') {
    test('passports: the delete is announced in a live region', async ({ page }) => {
      await announce(page);
    });
  } else {
    test(`[E-2] ${section.label}: deleting an item is announced to screen readers`, async ({
      page,
    }) => {
      await announce(page);
    });
  }
}

// ---------------------------------------------------------------------------------------------
// 2. Rapid repeated clicks
// ---------------------------------------------------------------------------------------------

const CREATE_BUTTON: Record<Section['kind'], string | RegExp> = {
  board: /Спочатку → Потім/,
  story: '+ Нова історія',
  talk: '+ Порожня дошка',
  scale: '+ Порожня шкала',
  passport: '+ Новий паспорт',
  keyring: '+ Порожній набір',
};

for (const section of SECTIONS) {
  test.describe(`${section.label}: rapid clicks`, () => {
    test(`${section.kind === 'talk' ? '[E-3] ' : ''}a double click on the add button creates exactly one item`, async ({
      page,
    }) => {
      await page.goto(section.list);
      const add = page.getByRole('button', { name: CREATE_BUTTON[section.kind] }).first();
      await expect(add).toBeEnabled();
      await add.dblclick();
      await expect.poll(() => count(page, section.store)).toBeGreaterThan(0);
      // Let a late second write land before counting.
      await page.waitForTimeout(500);
      expect(await count(page, section.store), 'records created by one double click').toBe(1);
      await expectIntegrity(page);
    });

    if (section.duplicate) {
      test('a double click on «Дублювати» makes exactly one copy', async ({ page }) => {
        const id = await section.create(page);
        await page.goto(section.list);
        await expect(section.row(page, id)).toBeVisible();
        const copy = section.row(page, id);
        // Open the menu where there is one, then double-click the duplicate button.
        const more = copy.getByRole('button', { name: /^Інші дії/ });
        if (await more.count()) await more.click();
        const button = copy.getByRole('button', { name: /^Дублювати/ });
        await button.dblclick();
        await expect.poll(() => count(page, section.store)).toBeGreaterThan(1);
        await page.waitForTimeout(500);
        expect(await count(page, section.store), 'original plus one copy').toBe(2);
        await expectIntegrity(page);
      });
    }

    if (section.duplicate) {
      test('two quick taps on «Дублювати», each counted as a first, make one copy', async ({
        page,
      }) => {
        const id = await section.create(page);
        await page.goto(section.list);
        const row = section.row(page, id);
        await expect(row).toBeVisible();
        const more = row.getByRole('button', { name: /^Інші дії/ });
        if (await more.count()) await more.click();
        const button = row.getByRole('button', { name: /^Дублювати/ });
        await button.scrollIntoViewIfNeeded();
        const { x, y, width, height } = (await button.boundingBox())!;
        const address = page.url();
        // As on an iPad: both clicks say `detail: 1`. The first copy is made before the second tap.
        for (let tap = 0; tap < 2; tap++) {
          await page.mouse.click(x + width / 2, y + height / 2);
          await page.waitForTimeout(tap ? 500 : 200);
        }
        expect(await count(page, section.store), 'original plus one copy').toBe(2);
        expect(page.url()).toBe(address);
        await expectIntegrity(page);
      });

      test('keyboard focus stays in the list after «Дублювати»', async ({ page }) => {
        const id = await section.create(page);
        await page.goto(section.list);
        const row = section.row(page, id);
        await expect(row).toBeVisible();
        const more = row.getByRole('button', { name: /^Інші дії/ });
        if (await more.count()) await more.press('Enter');
        await row.getByRole('button', { name: /^Дублювати/ }).press('Enter');
        await expect.poll(() => count(page, section.store)).toBeGreaterThan(1);
        await expect(page.locator('main :focus')).toHaveCount(1);
      });
    }

    test('the confirm dialog stays open while the deletion is pending', async ({ page }) => {
      const id = await section.create(page);
      await page.goto(section.list);
      await section.askDelete(page, id);

      // Hold a write transaction on the store so deletion cannot finish until released.
      await page.evaluate(
        (store) =>
          new Promise<void>((resolve, reject) => {
            const open = indexedDB.open('visual-supports-ua');
            open.onerror = () => reject(open.error);
            open.onsuccess = () => {
              const db = open.result;
              const tx = db.transaction(store, 'readwrite');
              const records = tx.objectStore(store);
              let released = false;
              document.addEventListener('release-delete-test', () => (released = true), {
                once: true,
              });
              tx.oncomplete = () => db.close();
              tx.onabort = () => reject(tx.error);
              const hold = () => {
                resolve();
                if (!released) records.count().onsuccess = hold;
              };
              records.count().onsuccess = hold;
            };
          }),
        section.store,
      );
      const dialog = page.locator('dialog[open]');
      const confirm = dialog.getByRole('button', { name: 'Видалити', exact: true });
      try {
        await confirm.click();
        await expect(confirm).toBeDisabled();
        await expect(dialog.getByRole('button', { name: 'Скасувати' })).toBeDisabled();
        await page.keyboard.press('Escape');
        await expect(dialog).toBeVisible();
      } finally {
        await page.evaluate(() => document.dispatchEvent(new Event('release-delete-test')));
      }
      await expect(dialog).toHaveCount(0);
      await expect(section.row(page, id)).toHaveCount(0);
    });

    test(`${section.kind === 'passport' ? '[E-4] ' : ''}a double click on the confirm button deletes one item and leaves its neighbour`, async ({
      page,
    }) => {
      const first = await section.create(page);
      const second = await section.create(page);
      await page.goto(section.list);
      await section.askDelete(page, first);
      const dialog = page.locator('dialog[open]');
      await expect(dialog).toBeVisible();
      await dialog.getByRole('button', { name: 'Видалити', exact: true }).dblclick();
      await expect.poll(() => count(page, section.store)).toBe(1);
      await page.waitForTimeout(300);
      // The second click lands on whatever lies under the closed dialog: it must stay on the list.
      expect(new URL(page.url()).pathname, 'still on the list').toBe(section.list);
      await expect(section.row(page, second)).toBeVisible();
      await expect(section.row(page, first)).toHaveCount(0);
      await expectIntegrity(page);
    });

    // The second click of a double click can arrive just after the delete is done and the dialog
    // has closed. The page ignores pointer clicks for a moment, so it must not reach the
    // neighbour that has moved up under the pointer.
    test(`a fresh tap right after the confirm dialog closes still works`, async ({ page }) => {
      const first = await section.create(page);
      const second = await section.create(page);
      await page.goto(section.list);
      await section.askDelete(page, first);
      const dialog = page.locator('dialog[open]');
      await dialog.getByRole('button', { name: 'Видалити', exact: true }).click();
      await page.waitForFunction(() => !document.querySelector('dialog[open]'));
      await section.askDelete(page, second);
      await expect(page.locator('dialog[open]'), 'the next delete opens its dialog').toBeVisible();
    });

    test(`a click right after the confirm dialog closes does not reach the page under it`, async ({
      page,
    }) => {
      const first = await section.create(page);
      const second = await section.create(page);
      await page.goto(section.list);
      await section.askDelete(page, first);
      const dialog = page.locator('dialog[open]');
      await expect(dialog).toBeVisible();
      await dialog.getByRole('button', { name: 'Видалити', exact: true }).click();
      await page.waitForFunction(() => !document.querySelector('dialog[open]'));
      // On a board or story the «Інші дії» button opens a menu with «Видалити»; on the other
      // lists the row's own «Видалити…» button opens a dialog.
      const neighbour = section.row(page, second);
      const trigger = neighbour.getByRole('button', {
        name: section.kind === 'board' || section.kind === 'story' ? /^Інші дії/ : /^Видалити/,
      });
      // The late click is the second click of the same double click (`detail` 2), not a new tap.
      const box = (await trigger.boundingBox())!;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down({ clickCount: 2 });
      await page.mouse.up({ clickCount: 2 });
      await page.waitForTimeout(150);
      await expect(page.locator('dialog[open]'), 'no dialog opened by the late click').toHaveCount(
        0,
      );
      await expect(neighbour.getByRole('button', { name: 'Видалити', exact: true })).toBeHidden();
      await expect(section.row(page, second)).toBeVisible();
    });
  });
}

// A ready template is a second way to add. The same double click must still make one item.
const TEMPLATE_BUTTON: Record<Section['kind'], (page: Page) => Locator> = {
  board: (page) => page.locator('app-template-tile').first().getByRole('button'),
  story: (page) => page.getByRole('button', { name: 'Створити копію історії «Я мию руки»' }),
  talk: (page) => page.getByRole('button', { name: 'Урок' }),
  scale: (page) => page.getByRole('button', { name: /^Мій голос/ }),
  passport: (page) => page.locator('.template-card').first(),
  keyring: (page) => page.getByRole('button', { name: /^Мої прохання/ }),
};

for (const section of SECTIONS) {
  test(`${section.kind === 'talk' ? '[E-3] ' : ''}${section.label}: a double click on a ready template creates exactly one item`, async ({
    page,
  }) => {
    await page.goto(section.list);
    const tile = TEMPLATE_BUTTON[section.kind](page);
    await expect(tile).toBeEnabled();
    await tile.dblclick();
    await expect.poll(() => count(page, section.store)).toBeGreaterThan(0);
    await page.waitForTimeout(800);
    expect(await count(page, section.store), 'records created by one double click').toBe(1);
    await expectIntegrity(page);
  });
}

// Removing one row inside an editor has no confirm step: a double click must not remove two.
test.describe('rapid clicks inside editors', () => {
  test('[E-7] story: a double click on «Видалити сторінку» removes one page', async ({ page }) => {
    await page.goto('/stories');
    await page.getByRole('button', { name: 'Створити копію історії «Я мию руки»' }).click();
    await page.waitForURL(/\/stories\/[^/]+\/edit$/);
    const pages = page.locator('section.pages-list article.page-card');
    // Count only once the editor has rendered its pages, or the count is of a blank page.
    await expect(pages.first()).toBeVisible();
    const before = await pages.count();
    expect(before).toBeGreaterThan(3);
    await page.getByRole('button', { name: 'Видалити сторінку 2' }).dblclick();
    await expect(page.getByText('✓ Збережено')).toBeVisible();
    await page.waitForTimeout(500);
    expect(await pages.count(), 'pages left after one double click').toBe(before - 1);
  });

  // The browser's click count follows the pointer across targets and cannot be trusted: two quick
  // clicks on different «Видалити сторінку» buttons are still one double click for the user.
  test('story: two quick clicks on different «Видалити сторінку» buttons remove one page', async ({
    page,
  }) => {
    await page.goto('/stories');
    await page.getByRole('button', { name: 'Створити копію історії «Я мию руки»' }).click();
    await page.waitForURL(/\/stories\/[^/]+\/edit$/);
    const pages = page.locator('section.pages-list article.page-card');
    await expect(pages.first()).toBeVisible();
    const before = await pages.count();
    expect(before).toBeGreaterThan(4);
    await page.getByRole('button', { name: 'Видалити сторінку 2' }).click();
    await page.getByRole('button', { name: 'Видалити сторінку 3' }).click({ force: true });
    await expect(page.getByText('✓ Збережено')).toBeVisible();
    await page.waitForTimeout(500);
    expect(await pages.count(), 'pages left after two quick clicks').toBe(before - 1);
  });

  test('[E-7] keyring: a double click on «Видалити» of a card removes one card', async ({
    page,
  }) => {
    await page.goto('/keyrings');
    await page.getByRole('button', { name: /^Мої прохання/ }).click();
    await page.waitForURL(/\/keyrings\/[^/]+$/);
    // Count only once the editor has rendered its cards, or the count is of a blank page.
    await expect(page.getByLabel('Назва набору')).toBeVisible();
    const rows = page.locator('.card-row');
    await expect(rows.first()).toBeVisible();
    const before = await rows.count();
    expect(before).toBeGreaterThan(2);
    await page.getByRole('button', { name: /^Видалити картку 2:/ }).dblclick();
    await page.waitForTimeout(500);
    expect(await rows.count(), 'cards left after one double click').toBe(before - 1);
  });

  test('[E-7] passport: a double click on «Видалити» of an item removes one item', async ({
    page,
  }) => {
    await page.goto('/passports');
    await page.locator('.template-card').first().click();
    await page.waitForURL(/\/passports\/[^/]+$/);
    const section = page.getByRole('button', { name: /^Видалити пункт 1 розділу/ }).first();
    const label = (await section.getAttribute('aria-label'))!;
    const remove = page.getByRole('button', { name: label, exact: true });
    const all = page.getByRole('button', { name: /^Видалити пункт \d+ розділу/ });
    const before = await all.count();
    await remove.dblclick();
    await page.waitForTimeout(500);
    expect(await all.count(), 'items left after one double click').toBe(before - 1);
  });
});

// ---------------------------------------------------------------------------------------------
// 3. Cancel and Escape keep the item
// ---------------------------------------------------------------------------------------------

for (const section of SECTIONS) {
  test.describe(`${section.label}: cancelling a delete`, () => {
    test('Cancel keeps the item', async ({ page }) => {
      const id = await section.create(page);
      await page.goto(section.list);
      await deleteItem(page, section, id, 'cancel');
      await expect(section.row(page, id)).toBeVisible();
      expect(await count(page, section.store)).toBe(1);
      // The same item can still be deleted afterwards.
      await page.reload();
      await deleteItem(page, section, id);
      await expect(section.row(page, id)).toHaveCount(0);
    });

    test('Escape keeps the item', async ({ page }) => {
      const id = await section.create(page);
      await page.goto(section.list);
      await deleteItem(page, section, id, 'escape');
      await expect(section.row(page, id)).toBeVisible();
      expect(await count(page, section.store)).toBe(1);
    });
  });
}

// ---------------------------------------------------------------------------------------------
// 4. Old URLs of a deleted item
// ---------------------------------------------------------------------------------------------

const NOT_FOUND = /не знайдено|видалено|не існує/i;

/** A page that is neither blank nor an editor of something that no longer exists. */
async function expectNotFoundPage(page: Page, url: string): Promise<void> {
  const here = new URL(page.url()).pathname;
  const redirected = here === '/' || !here.includes(url.split('/')[2] ?? '###');
  if (redirected) {
    await expect(page.locator('main')).not.toBeEmpty();
    return;
  }
  await expect(page.locator('main'), `${url} shows a message`).toContainText(NOT_FOUND);
  await expect(
    page.locator('main a, main button').first(),
    `${url} offers a way out`,
  ).toBeVisible();
}

for (const section of SECTIONS) {
  test(`${section.label}: Back, reload and old links of a deleted item show a clear not-found page`, async ({
    page,
  }) => {
    const id = await section.create(page);
    const editorUrl = new URL(page.url()).pathname;
    await page.goto(section.list);
    await deleteItem(page, section, id);
    await expect(section.row(page, id)).toHaveCount(0);

    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`${editorUrl}$`));
    await expectNotFoundPage(page, editorUrl);
    await page.reload();
    await expectNotFoundPage(page, editorUrl);

    for (const url of section.urls(id)) {
      await page.goto(url);
      await expectNotFoundPage(page, url);
    }
    await page.goto(section.list);
    await expect(section.row(page, id)).toHaveCount(0);
  });
}

// ---------------------------------------------------------------------------------------------
// 5. Two tabs: B deletes what A is editing
// ---------------------------------------------------------------------------------------------

/** A second tab of the same browser profile, with the same offline fixtures as the first. */
async function newTab(context: BrowserContext): Promise<Page> {
  const tab = await context.newPage();
  await mockArasaac(tab);
  await tab.route('**/audio/manifest.json', (route) => route.fulfill({ status: 404 }));
  return tab;
}

for (const section of SECTIONS) {
  test(`${section.label}: tab B deletes what tab A is editing, then A saves`, async ({
    page,
    context,
  }) => {
    const id = await section.create(page);
    await expect(page.getByText('✓ Збережено')).toBeVisible();
    const tabB = await newTab(context);
    await tabB.goto(section.list);
    await deleteItem(tabB, section, id);
    await expect(section.row(tabB, id)).toHaveCount(0);
    expect(await count(tabB, section.store)).toBe(0);

    // Tab A still shows the editor and the user keeps typing.
    await section.titleField(page).fill('Змінена назва');
    await section.titleField(page).blur();
    await page.waitForTimeout(2000);

    // Nothing must come back to life in the database.
    expect(await count(tabB, section.store), 'the deleted item must stay deleted').toBe(0);
    // Tab A must say that the item is gone.
    await expect(page.locator('main'), 'a clear message in tab A').toContainText(
      /видалено|не знайдено|вже змінено/i,
    );
    await expectIntegrity(tabB);

    // «Зберегти ще раз» must not bring the deleted item back either.
    const retry = page.getByRole('button', { name: 'Зберегти ще раз' });
    if (await retry.count()) {
      await retry.click();
      await page.waitForTimeout(500);
      expect(await count(tabB, section.store), 'the retry must not resurrect the item').toBe(0);
      await expect(page.locator('main')).toContainText(/видалено|не знайдено|вже змінено/i);
    }
  });

  test(`${section.label}: a list open in tab A follows what tab B adds and deletes`, async ({
    page,
    context,
  }) => {
    await page.goto(section.list);
    const tabB = await newTab(context);
    const id = await section.create(tabB);
    await tabB.goto(section.list);
    await expect(section.row(page, id), 'tab A sees the new item without reload').toBeVisible();
    await deleteItem(tabB, section, id);
    await expect(section.row(page, id), 'tab A drops the deleted item without reload').toHaveCount(
      0,
    );
  });
}

// ---------------------------------------------------------------------------------------------
// 6. Deleting a photo that is in use
// ---------------------------------------------------------------------------------------------

/** Replaces one stored record with `change(record)`; everything else stays as the app saved it. */
async function patchRecord(
  page: Page,
  store: StoreName,
  id: string,
  change: (record: any) => any,
): Promise<void> {
  const record = (await dumpDb(page))[store].find((row) => row.id === id);
  expect(record, `${store} ${id}`).toBeTruthy();
  const next = change(structuredClone(record));
  await page.evaluate(
    ([name, value]) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('visual-supports-ua');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction(name as string, 'readwrite');
          tx.objectStore(name as string).put(value);
          tx.oncomplete = () => {
            open.result.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    [store, next] as const,
  );
}

/** Adds a photo to «Мої символи» through the picker and returns its id. */
async function addPhoto(page: Page, label: string): Promise<string> {
  await page.goto('/symbols');
  await page.getByRole('button', { name: 'Додати символ' }).click();
  const picker = page.getByRole('dialog', { name: 'Вибір символу' });
  await picker.getByRole('tab', { name: 'Мої фото' }).click();
  await picker.getByLabel('Файл із фото').setInputFiles({
    name: 'photo.png',
    mimeType: 'image/png',
    buffer: COLOUR_PNG,
  });
  await picker.getByLabel('Підпис під символом').fill(label);
  await picker.getByRole('button', { name: 'Зберегти і додати' }).click();
  await expect(picker).toBeHidden();
  await expect(page.getByRole('list', { name: 'Збережені символи' })).toContainText(label);
  const photo = (await dumpDb(page)).symbols.find((row) => row.source === 'photo');
  expect(photo, 'the photo is stored').toBeTruthy();
  return photo.id;
}

/** Every image on the page has loaded: none is broken, none points at a revoked blob. */
async function expectNoBrokenImages(page: Page, where: string): Promise<void> {
  await page.waitForFunction(() => [...document.images].every((img) => img.complete), undefined, {
    timeout: 5000,
  });
  const broken = await page.evaluate(() =>
    [...document.images]
      .filter((img) => img.currentSrc || img.getAttribute('src'))
      .filter((img) => img.complete && img.naturalWidth === 0)
      .map((img) => (img.currentSrc || img.src).slice(0, 80)),
  );
  expect(broken, `broken images on ${where}`).toEqual([]);
}

test('a photo used by every kind of material: the warning lists them and nothing breaks after the delete', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const photo = await addPhoto(page, 'Моя мама');

  // One of each, all showing the photo.
  const ids = {} as Record<Section['kind'], string>;
  for (const section of SECTIONS) ids[section.kind] = await section.create(page);
  await patchRecord(page, 'boards', ids.board, (b) => {
    b.items[0].symbolId = photo;
    return b;
  });
  await patchRecord(page, 'stories', ids.story, (s) => {
    s.pages[0].symbolIds = [photo];
    return s;
  });
  await patchRecord(page, 'talkBoards', ids.talk, (t) => {
    t.cells[0] = { symbolId: photo, label: 'мама' };
    return t;
  });
  await patchRecord(page, 'scales', ids.scale, (s) => {
    s.levels[0].symbolId = photo;
    return s;
  });
  await patchRecord(page, 'passports', ids.passport, (p) => {
    p.photoId = photo;
    p.sections.likes = [{ text: 'мама', symbolId: photo }];
    return p;
  });
  await patchRecord(page, 'keyringSets', ids.keyring, (k) => {
    k.cards = [{ id: 'card-1', symbolId: photo, label: 'мама' }];
    return k;
  });
  await expectIntegrity(page);

  const allUrls = SECTIONS.flatMap((section) => section.urls(ids[section.kind]));
  let imagesBefore = 0;
  for (const url of allUrls) {
    await page.goto(url);
    await expect(page.locator('main')).not.toBeEmpty();
    await expectNoBrokenImages(page, `${url} (before)`);
    imagesBefore += await page.locator('main img').count();
  }
  expect(imagesBefore, 'the pages really show pictures before the delete').toBeGreaterThan(5);

  await page.goto('/symbols');
  await page.getByRole('button', { name: 'Видалити: Моя мама' }).click();
  const dialog = page.getByRole('dialog', { name: /Видалити «Моя мама»\?/ });
  await expect(dialog).toBeVisible();
  const warning = dialog.getByRole('alert');
  for (const place of [
    'на 1 дошці',
    'в 1 історії',
    'на 1 дошці спілкування',
    'в 1 шкалі',
    'в 1 паспорті',
    'в 1 наборі карток на брелок',
  ]) {
    await expect(warning, place).toContainText(place);
  }
  // Escape keeps the photo and every reference.
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('list', { name: 'Збережені символи' })).toContainText('Моя мама');
  await expectIntegrity(page);

  await page.getByRole('button', { name: 'Видалити: Моя мама' }).click();
  await dialog.getByRole('button', { name: /^Видалити й прибрати з/ }).click();
  await expect(page.getByRole('list', { name: 'Збережені символи' })).toHaveCount(0);
  await expect(page.getByText('Тут буде все, що ви збережете.')).toBeVisible();
  const after = await dumpDb(page);
  expect(after.symbols.some((row) => row.id === photo)).toBe(false);
  await expectIntegrity(page);

  for (const url of allUrls) {
    await page.goto(url);
    await expect(page.locator('main'), url).not.toBeEmpty();
    await expectNoBrokenImages(page, `${url} (after)`);
  }
  // The materials themselves survive.
  for (const section of SECTIONS) {
    await page.goto(section.list);
    await expect(section.row(page, ids[section.kind])).toBeVisible();
  }
});

test('deleting an unused photo shows no warning and removes it from the list at once', async ({
  page,
}) => {
  await addPhoto(page, 'Сам по собі');
  await page.getByRole('button', { name: 'Видалити: Сам по собі' }).click();
  const dialog = page.getByRole('dialog', { name: /Видалити «Сам по собі»\?/ });
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Видалити', exact: true }).click();
  await expect(page.getByRole('list', { name: 'Збережені символи' })).toHaveCount(0);
  await expect(dialog).toBeHidden();
  await expectIntegrity(page);
});

test('[E-1] symbols: focus is not lost to <body> after deleting a photo', async ({ page }) => {
  await addPhoto(page, 'Сам по собі');
  await page.getByRole('button', { name: 'Видалити: Сам по собі' }).click();
  await page
    .getByRole('dialog', { name: /Видалити «Сам по собі»\?/ })
    .getByRole('button', { name: 'Видалити', exact: true })
    .click();
  await expect(page.getByRole('list', { name: 'Збережені символи' })).toHaveCount(0);
  expect(await focusedName(page), 'focus after deleting a photo').not.toBe('body');
});

// ---------------------------------------------------------------------------------------------
// Child profiles in settings
// ---------------------------------------------------------------------------------------------

async function addProfile(page: Page, name: string): Promise<void> {
  await page.goto('/settings');
  await page.getByRole('button', { name: 'Додати профіль' }).click();
  const dialog = page.getByRole('dialog', { name: 'Новий профіль' });
  await dialog.getByLabel('Ім’я або псевдонім').fill(name);
  await dialog.getByRole('button', { name: 'Зберегти' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: `Видалити профіль «${name}»` })).toBeVisible();
}

test.describe('child profiles in settings', () => {
  test('add then delete: the list updates at once and Cancel and Escape keep the profile', async ({
    page,
  }) => {
    await addProfile(page, 'Марійка');
    expect(await count(page, 'childProfiles')).toBe(1);
    const remove = page.getByRole('button', { name: 'Видалити профіль «Марійка»' });
    const confirm = page.getByRole('dialog', { name: /Видалити профіль «Марійка»\?/ });

    await remove.click();
    await confirm.getByRole('button', { name: 'Скасувати' }).click();
    await expect(confirm).toBeHidden();
    await expect(remove).toBeVisible();
    await remove.click();
    await page.keyboard.press('Escape');
    await expect(confirm).toBeHidden();
    await expect(remove).toBeVisible();
    expect(await count(page, 'childProfiles')).toBe(1);

    await remove.click();
    await confirm.getByRole('button', { name: 'Видалити', exact: true }).click();
    await expect(remove).toHaveCount(0);
    expect(await count(page, 'childProfiles')).toBe(0);
    await expectIntegrity(page);
  });

  test('a double click on «Зберегти» and on the confirm button adds and removes one profile', async ({
    page,
  }) => {
    await page.goto('/settings');
    await page.getByRole('button', { name: 'Додати профіль' }).click();
    const dialog = page.getByRole('dialog', { name: 'Новий профіль' });
    await dialog.getByLabel('Ім’я або псевдонім').fill('Данилко');
    await dialog.getByRole('button', { name: 'Зберегти' }).dblclick();
    await expect(dialog).toBeHidden();
    await page.waitForTimeout(400);
    expect(await count(page, 'childProfiles'), 'profiles after a double click').toBe(1);

    await page.getByRole('button', { name: 'Видалити профіль «Данилко»' }).click();
    await page
      .getByRole('dialog', { name: /Видалити профіль «Данилко»\?/ })
      .getByRole('button', { name: 'Видалити', exact: true })
      .dblclick();
    await expect(page.getByRole('button', { name: /Видалити профіль/ })).toHaveCount(0);
    expect(await count(page, 'childProfiles')).toBe(0);
  });

  test('[E-1] settings: focus is not lost to <body> after deleting a profile', async ({ page }) => {
    await addProfile(page, 'Марійка');
    await page.getByRole('button', { name: 'Видалити профіль «Марійка»' }).click();
    await page
      .getByRole('dialog', { name: /Видалити профіль «Марійка»\?/ })
      .getByRole('button', { name: 'Видалити', exact: true })
      .click();
    await expect(page.getByRole('button', { name: /Видалити профіль/ })).toHaveCount(0);
    expect(await focusedName(page), 'focus after deleting a profile').not.toBe('body');
  });

  test('deleting a profile keeps its boards and stories and the open library recovers', async ({
    page,
    context,
  }) => {
    await addProfile(page, 'Марійка');
    const profileId = (await dumpDb(page)).childProfiles[0].id;

    // A board and a story made for the profile.
    await page.goto('/');
    await page.getByLabel('Профіль дитини').selectOption({ label: 'Марійка' });
    await page
      .getByRole('button', { name: /Спочатку → Потім/ })
      .first()
      .click();
    await page.waitForURL(/\/board\/[^/]+\/edit$/);
    const boardId = /\/board\/([^/]+)\/edit$/.exec(page.url())![1];
    await page.goto('/stories');
    await page.getByLabel('Профіль дитини').selectOption({ label: 'Марійка' });
    await page.getByRole('button', { name: '+ Нова історія' }).click();
    await page.waitForURL(/\/stories\/[^/]+\/edit$/);
    const dump = await dumpDb(page);
    expect(dump.boards[0].childProfileId).toBe(profileId);
    expect(dump.stories[0].childProfileId).toBe(profileId);

    // Tab A: the library filtered to the profile. Tab B deletes the profile.
    await page.goto('/');
    await page.getByLabel('Профіль дитини').selectOption({ label: 'Марійка' });
    await expect(page.locator('app-board-card')).toHaveCount(1);
    const tabB = await newTab(context);
    await tabB.goto('/settings');
    await tabB.getByRole('button', { name: 'Видалити профіль «Марійка»' }).click();
    await tabB
      .getByRole('dialog', { name: /Видалити профіль «Марійка»\?/ })
      .getByRole('button', { name: 'Видалити', exact: true })
      .click();
    await expect(tabB.getByRole('button', { name: /Видалити профіль/ })).toHaveCount(0);

    // The board is still listed (the filter must not keep hiding it) and still opens.
    await expect(page.locator('app-board-card')).toHaveCount(1);
    await expect(page.getByLabel('Профіль дитини')).toHaveCount(0);
    await page.goto(`/board/${boardId}/edit`);
    await expect(page.getByLabel('Назва дошки')).toHaveValue('Спочатку / Потім');
    const after = await dumpDb(page);
    expect(after.boards[0].childProfileId).toBeUndefined();
    expect(after.stories[0].childProfileId).toBeUndefined();
    await expectIntegrity(page);
  });
});

// ---------------------------------------------------------------------------------------------
// 7. Kid home
// ---------------------------------------------------------------------------------------------

test.describe('kid home', () => {
  test('tiles of deleted board, story and talk board disappear; kid screen and adult exit still work', async ({
    page,
  }) => {
    test.slow();
    const seeded = await seedThreeSupports(page);
    await page.goto('/kid/setup');
    await addAllTiles(page, seeded);

    const [boards, stories, talk] = [SECTIONS[0], SECTIONS[1], SECTIONS[2]];
    await page.goto(boards.list);
    await deleteItem(page, boards, seeded.boardId);
    await page.goto(stories.list);
    await deleteItem(page, stories, seeded.storyId);
    await page.goto(talk.list);
    await deleteItem(page, talk, seeded.talkId);

    await page.goto('/kid/setup');
    await expect(page.locator('.selected-item')).toHaveCount(1);
    await expect(page.locator('.selected-item .item-title')).toHaveText(['Таймер · 1 хв']);
    // No broken or "unknown" entry is left in the picker either.
    await expect(page.getByRole('button', { name: /Додати дошку «/ })).toHaveCount(0);

    // The setup page rewrites the saved list: the deleted ids are gone from it as well.
    await page.getByRole('button', { name: /Прибрати «Таймер/ }).click();
    await page.getByRole('button', { name: '1 хв', exact: true }).click();
    await page.getByRole('button', { name: /Додати таймер · 1 хв/ }).click();
    await launchKidScreen(page, 1);
    await expectNoAdultShell(page);
    await exitAsAdult(page);
    await expect(page.locator('.selected-item')).toHaveCount(1);
  });

  test('the child screen is open while the adult deletes its board: the old tile ends on a way back, never a dead end', async ({
    page,
    context,
  }) => {
    test.slow();
    const seeded = await seedThreeSupports(page);
    await page.goto('/kid/setup');
    await addAllTiles(page, seeded);
    await launchKidScreen(page, 4);

    const adult = await newTab(context);
    await adult.goto('/');
    await deleteItem(adult, SECTIONS[0], seeded.boardId);
    await adult.goto('/stories');
    await deleteItem(adult, SECTIONS[1], seeded.storyId);
    await adult.goto('/talk');
    await deleteItem(adult, SECTIONS[2], seeded.talkId);

    // The child screen follows the database (or at worst a tile leads to an explained dead end).
    await expect(page.locator('.kid-tile')).toHaveCount(1);
    await expectNoAdultShell(page);
    await page.reload();
    await expect(page.locator('.kid-tile')).toHaveCount(1);
    await expectNoAdultShell(page);
    await exitAsAdult(page);
  });

  test('a child screen whose only tiles were deleted is not blank and the adult can still leave', async ({
    page,
    context,
  }) => {
    const seeded = await seedThreeSupports(page);
    await page.goto('/kid/setup');
    await page.getByRole('button', { name: `Додати дошку «${seeded.boardTitle}»` }).click();
    await expect(page.locator('.selected-item')).toHaveCount(1);
    await launchKidScreen(page, 1);

    const adult = await newTab(context);
    await adult.goto('/');
    await deleteItem(adult, SECTIONS[0], seeded.boardId);

    await page.reload();
    await expectNoAdultShell(page);
    await expect(page.locator('.kid-tile')).toHaveCount(0);
    await expect(page.locator('main')).not.toBeEmpty();
    await expect(page.locator('.kid-exit-btn')).toBeVisible();
    await exitAsAdult(page);
    await expect(page.getByText('Досягнуто максимуму')).toHaveCount(0);
  });

  test('tiles of deleted items do not use up the six places', async ({ page }) => {
    test.slow();
    // Fill the six places with two boards, a story, a talk board and two timers…
    const seeded = await seedThreeSupports(page);
    await page.goto('/');
    await SECTIONS[0].duplicate!(page, seeded.boardId);
    await expect(page.locator('app-board-card')).toHaveCount(2);
    await page.goto('/kid/setup');
    for (const name of [
      `Додати дошку «${seeded.boardTitle}»`,
      `Додати історію «${seeded.storyTitle}»`,
      `Додати дошку спілкування «${seeded.talkTitle}»`,
    ]) {
      await page.getByRole('button', { name }).first().click();
    }
    await page.getByRole('button', { name: '1 хв', exact: true }).click();
    await page.getByRole('button', { name: /Додати таймер · 1 хв/ }).click();
    await page.getByRole('button', { name: '2 хв', exact: true }).click();
    await page.getByRole('button', { name: /Додати таймер · 2 хв/ }).click();
    await page.getByRole('button', { name: '3 хв', exact: true }).click();
    await page.getByRole('button', { name: /Додати таймер · 3 хв/ }).click();
    await expect(page.locator('.selected-item')).toHaveCount(6);

    // …delete two of the items, and there must be room for new tiles again.
    await page.goto('/');
    await deleteItem(page, SECTIONS[0], seeded.boardId);
    await page.goto('/stories');
    await deleteItem(page, SECTIONS[1], seeded.storyId);
    await page.goto('/kid/setup');
    await expect(page.locator('.selected-item')).toHaveCount(4);
    await expect(page.getByText('Досягнуто максимуму')).toHaveCount(0);
    await page.getByRole('button', { name: '5 хв', exact: true }).click();
    await page.getByRole('button', { name: /Додати таймер · 5 хв/ }).click();
    await expect(page.locator('.selected-item')).toHaveCount(5);
    await page.reload();
    await expect(page.locator('.selected-item')).toHaveCount(5);
  });
});

// ---------------------------------------------------------------------------------------------
// 9. Voice recordings that nothing refers to
// ---------------------------------------------------------------------------------------------

/** A short silent mono 8-bit WAV. */
const WAV_BASE64 = (() => {
  const samples = 1600;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + samples, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(8000, 24);
  header.writeUInt32LE(8000, 28);
  header.writeUInt16LE(1, 32);
  header.writeUInt16LE(8, 34);
  header.write('data', 36);
  header.writeUInt32LE(samples, 40);
  return Buffer.concat([header, Buffer.alloc(samples, 128)]).toString('base64');
})();

/** Fake microphone and MediaRecorder, the way recording.e2e.ts does it. */
async function fakeMicrophone(page: Page): Promise<void> {
  await page.addInitScript((wav) => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: () => Promise.resolve({ getTracks: () => [{ stop: () => undefined }] }),
      },
    });
    class FakeRecorder {
      state = 'inactive';
      mimeType = 'audio/wav';
      ondataavailable?: (event: { data: Blob }) => void;
      onstop?: () => void;
      static isTypeSupported() {
        return false;
      }
      start() {
        this.state = 'recording';
      }
      stop() {
        this.state = 'inactive';
        const bytes = Uint8Array.from(atob(wav), (c) => c.charCodeAt(0));
        this.ondataavailable?.({ data: new Blob([bytes], { type: 'audio/wav' }) });
        this.onstop?.();
      }
    }
    Object.defineProperty(window, 'MediaRecorder', { value: FakeRecorder, configurable: true });
  }, WAV_BASE64);
}

async function recordedClips(page: Page): Promise<number> {
  return count(page, 'recordings');
}

/**
 * Waits until the board has really been saved with its clip. The «✓ Збережено» label cannot be
 * trusted for this: it may still show from an earlier save until the page re-renders, and a
 * delete or Cancel before the board is saved sees the clip as unreferenced. A clip that nothing
 * refers to is reported by the integrity check, so a clean check means the board refers to it.
 */
async function expectClipSaved(page: Page): Promise<void> {
  await expect.poll(() => integrity(page), { message: 'the board refers to the clip' }).toEqual([]);
  await expect.poll(() => recordedClips(page)).toBe(1);
}

async function recordStoryPage(page: Page, pageNumber: number): Promise<void> {
  await page.getByRole('checkbox', { name: /Читати сторінки/ }).check();
  const group = page.getByRole('group', {
    name: `Власний голос: сторінка ${pageNumber}`,
    exact: true,
  });
  await group.getByRole('button', { name: /Записати голос/ }).click();
  await group.getByRole('button', { name: 'Зупинити запис' }).click();
  await expect(group.getByRole('button', { name: 'Прослухати' })).toBeVisible();
}

async function recordScaleLevel(page: Page, level: number): Promise<void> {
  const group = page.getByRole('group', { name: new RegExp(`Власний голос: рівень ${level}`) });
  await group.getByRole('button', { name: /Записати голос/ }).click();
  await group.getByRole('button', { name: 'Зупинити запис' }).click();
  await expect(group.getByRole('button', { name: 'Прослухати' })).toBeVisible();
}

test.describe('voice clips', () => {
  test.beforeEach(async ({ page }) => {
    await fakeMicrophone(page);
  });

  // E-6 is re-scoped, not fixed in the editor. A clip recorded in the cell dialog is stored at once
  // and only removed by Cancel / re-recording. A reload or tab close cannot clean it up: a delete
  // started in `pagehide` never commits (checked in Chromium: the request is issued, the page is
  // gone, the row stays). The remaining orphan is collected by the start-up sweep of recordings
  // that nothing refers to and that are older than 24 hours. This test pins what is guaranteed:
  // the orphan is the only inconsistency, the board still opens and no other data is touched.
  test('[E-6] talk: reloading while a cell dialog holds a fresh recording leaves only that one unreferenced clip', async ({
    page,
  }) => {
    await page.goto('/talk');
    await page.getByRole('button', { name: 'Базові слова' }).click();
    await page.getByRole('button', { name: 'Клітинка 1, я' }).click();
    const dialog = page.getByRole('dialog', { name: 'Клітинка 1' });
    await dialog.getByRole('button', { name: 'Записати голос: я' }).click();
    await dialog.getByRole('button', { name: 'Зупинити запис' }).click();
    await expect(dialog.getByRole('button', { name: 'Прослухати' })).toBeVisible();
    expect(await recordedClips(page), 'the clip is stored while the dialog is open').toBe(1);

    await page.reload();
    await expect(page.getByLabel('Назва дошки')).toBeVisible();
    // Nothing refers to the clip any more. It stays until the sweep removes it, and it is the only
    // thing wrong: the board and its cells are intact.
    expect(await integrity(page), 'database after the reload').toEqual([
      expect.stringMatching(/^recording .*: orphan/),
    ]);
    await expectIntegrity(page, { allowOrphanRecordings: true });
    await expect(page.getByRole('button', { name: 'Клітинка 1, я' })).toBeVisible();
  });

  test('talk: Cancel after recording over a saved clip keeps the saved clip and nothing else', async ({
    page,
  }) => {
    await page.goto('/talk');
    await page.getByRole('button', { name: 'Базові слова' }).click();
    const dialog = page.getByRole('dialog', { name: 'Клітинка 1' });
    await page.getByRole('button', { name: 'Клітинка 1, я' }).click();
    await dialog.getByRole('button', { name: 'Записати голос: я' }).click();
    await dialog.getByRole('button', { name: 'Зупинити запис' }).click();
    await dialog.getByRole('button', { name: 'Зберегти' }).click();
    await expectClipSaved(page);
    expect(await recordedClips(page)).toBe(1);

    await page.getByRole('button', { name: 'Клітинка 1, я' }).click();
    await dialog.getByRole('button', { name: 'Перезаписати' }).click();
    await dialog.getByRole('button', { name: 'Зупинити запис' }).click();
    await expect(dialog.getByRole('button', { name: 'Прослухати' })).toBeVisible();
    await dialog.getByRole('button', { name: 'Скасувати' }).click();
    await page
      .getByRole('dialog', { name: 'Закрити без запису?' })
      .getByRole('button', { name: 'Закрити без запису' })
      .click();
    await expect.poll(() => recordedClips(page)).toBe(1);
    expect(await integrity(page)).toEqual([]);
  });

  test('talk: deleting the board deletes its clips', async ({ page }) => {
    await page.goto('/talk');
    await page.getByRole('button', { name: 'Базові слова' }).click();
    await page.getByRole('button', { name: 'Клітинка 1, я' }).click();
    const dialog = page.getByRole('dialog', { name: 'Клітинка 1' });
    await dialog.getByRole('button', { name: 'Записати голос: я' }).click();
    await dialog.getByRole('button', { name: 'Зупинити запис' }).click();
    await dialog.getByRole('button', { name: 'Зберегти' }).click();
    await expectClipSaved(page);
    const id = /\/talk\/([^/]+)$/.exec(page.url())![1];
    await page.goto('/talk');
    await deleteItem(page, SECTIONS[2], id);
    await expect(SECTIONS[2].row(page, id)).toHaveCount(0);
    expect(await recordedClips(page)).toBe(0);
    await expectIntegrity(page);
  });

  test('scale: shrinking to 3 levels and deleting the scale delete the clips of removed levels', async ({
    page,
  }) => {
    await page.goto('/scales');
    await page.getByRole('button', { name: /^Мій голос/ }).click();
    await page.waitForURL(/\/scales\/([^/]+)$/);
    const id = /\/scales\/([^/]+)$/.exec(page.url())![1];
    await recordScaleLevel(page, 5);
    await recordScaleLevel(page, 1);
    await expect.poll(() => recordedClips(page)).toBe(2);
    await expect(page.getByLabel('Кількість рівнів')).toBeEnabled();

    await page.getByLabel('Кількість рівнів').selectOption('3');
    await expect(page.getByLabel('Підпис рівня 3')).toBeVisible();
    await expect(page.getByLabel('Підпис рівня 4')).toHaveCount(0);
    // While the editor is open a cut-off level is kept, so raising the count restores it.
    await expectIntegrity(page, { allowOrphanRecordings: true });
    // Once the editor is left, the clip of the removed level must go.
    await page.getByRole('link', { name: /Усі шкали/ }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Шкали' })).toBeVisible();
    await expect.poll(() => recordedClips(page), 'the clip of the removed level 5').toBe(1);
    await expectIntegrity(page);

    await page.goto('/scales');
    await deleteItem(page, SECTIONS[3], id);
    await expect(SECTIONS[3].row(page, id)).toHaveCount(0);
    expect(await recordedClips(page)).toBe(0);
  });

  test('story: deleting a page deletes its clip; a copy keeps sharing the clip until both are gone', async ({
    page,
  }) => {
    await page.goto('/stories');
    await page.getByRole('button', { name: 'Створити копію історії «Я мию руки»' }).click();
    await page.waitForURL(/\/stories\/([^/]+)\/edit$/);
    await recordStoryPage(page, 1);
    await recordStoryPage(page, 2);
    await expect.poll(() => recordedClips(page)).toBe(2);
    await expect(page.getByText('✓ Збережено')).toBeVisible();

    await page.getByRole('button', { name: 'Видалити сторінку 2' }).click();
    await expect.poll(() => recordedClips(page), 'the clip of the deleted page').toBe(1);
    await expect(page.getByText('✓ Збережено')).toBeVisible();
    await expectIntegrity(page);

    // A copy refers to the same clip; deleting one of them must not take the sound from the other.
    await page.goto('/stories');
    const [original] = (await dumpDb(page)).stories.map((story) => story.id);
    await SECTIONS[1].duplicate!(page, original);
    await expect(page.locator('app-story-card')).toHaveCount(2);
    await deleteItem(page, SECTIONS[1], original);
    await expect(SECTIONS[1].row(page, original)).toHaveCount(0);
    expect(await recordedClips(page), 'the copy still has its voice').toBe(1);
    await expectIntegrity(page);

    const [copy] = (await dumpDb(page)).stories.map((story) => story.id);
    await deleteItem(page, SECTIONS[1], copy);
    await expect(SECTIONS[1].row(page, copy)).toHaveCount(0);
    expect(await recordedClips(page), 'no clip is left once nothing uses it').toBe(0);
  });

  test('scale: re-recording a level and reloading at once leaves no orphan clip', async ({
    page,
  }) => {
    await page.goto('/scales');
    await page.getByRole('button', { name: /^Мій голос/ }).click();
    await page.waitForURL(/\/scales\/([^/]+)$/);
    await recordScaleLevel(page, 2);
    await expect(page.getByLabel('Кількість рівнів')).toBeEnabled();
    const level = page.getByRole('group', { name: /Власний голос: рівень 2/ });
    await level.getByRole('button', { name: 'Перезаписати' }).click();
    await level.getByRole('button', { name: 'Зупинити запис' }).click();
    await expect(level.getByRole('button', { name: 'Прослухати' })).toBeVisible();
    await page.reload();
    await expect(page.getByLabel('Назва шкали')).toBeVisible();
    await expect.poll(() => integrity(page), 'database after the reload').toEqual([]);
    expect(await recordedClips(page)).toBe(1);
  });

  test('story: re-recording a page and reloading at once leaves no orphan clip', async ({
    page,
  }) => {
    await page.goto('/stories');
    await page.getByRole('button', { name: 'Створити копію історії «Я мию руки»' }).click();
    await page.waitForURL(/\/stories\/([^/]+)\/edit$/);
    await recordStoryPage(page, 1);
    await expect(page.getByText('✓ Збережено')).toBeVisible();
    const group = page.getByRole('group', { name: 'Власний голос: сторінка 1', exact: true });
    await group.getByRole('button', { name: 'Перезаписати' }).click();
    await group.getByRole('button', { name: 'Зупинити запис' }).click();
    await expect(group.getByRole('button', { name: 'Прослухати' })).toBeVisible();
    await page.reload();
    await expect(page.getByLabel('Назва історії')).toBeVisible();
    await expect.poll(() => integrity(page), 'database after the reload').toEqual([]);
    expect(await recordedClips(page)).toBe(1);
  });

  test('talk: saving a re-recorded cell removes the old clip', async ({ page }) => {
    await page.goto('/talk');
    await page.getByRole('button', { name: 'Базові слова' }).click();
    const dialog = page.getByRole('dialog', { name: 'Клітинка 1' });
    await page.getByRole('button', { name: 'Клітинка 1, я' }).click();
    await dialog.getByRole('button', { name: 'Записати голос: я' }).click();
    await dialog.getByRole('button', { name: 'Зупинити запис' }).click();
    await dialog.getByRole('button', { name: 'Зберегти' }).click();
    await expect(page.getByText('✓ Збережено')).toBeVisible();
    await page.getByRole('button', { name: 'Клітинка 1, я' }).click();
    await dialog.getByRole('button', { name: 'Перезаписати' }).click();
    await dialog.getByRole('button', { name: 'Зупинити запис' }).click();
    await expect(dialog.getByRole('button', { name: 'Прослухати' })).toBeVisible();
    await dialog.getByRole('button', { name: 'Зберегти' }).click();
    await expect(dialog).toBeHidden();
    await page.waitForTimeout(500); // the save itself is not debounced; give the write time to land
    await page.reload();
    await expect(page.getByLabel('Назва дошки')).toBeVisible();
    await expect.poll(() => integrity(page), 'database after the reload').toEqual([]);
    expect(await recordedClips(page)).toBe(1);
  });

  test('story: editing a copy never takes the voice away from the original', async ({ page }) => {
    await page.goto('/stories');
    await page.getByRole('button', { name: 'Створити копію історії «Я мию руки»' }).click();
    await page.waitForURL(/\/stories\/([^/]+)\/edit$/);
    await recordStoryPage(page, 1);
    await recordStoryPage(page, 2);
    await expect(page.getByText('✓ Збережено')).toBeVisible();
    const originalId = /\/stories\/([^/]+)\/edit$/.exec(page.url())![1];
    await page.goto('/stories');
    await SECTIONS[1].duplicate!(page, originalId);
    await expect(page.locator('app-story-card')).toHaveCount(2);
    const copyId = (await dumpDb(page)).stories.find((story) => story.id !== originalId).id;

    await page.goto(`/stories/${copyId}/edit`);
    await page.getByRole('button', { name: 'Видалити сторінку 1' }).click();
    const first = page.getByRole('group', { name: 'Власний голос: сторінка 1', exact: true });
    await first.getByRole('button', { name: 'Видалити запис' }).click();
    await expect(page.getByText('✓ Збережено')).toBeVisible();

    await page.goto('/');
    const stories = (await dumpDb(page)).stories;
    const original = stories.find((story) => story.id === originalId);
    expect(original.pages.filter((p: { recordingId?: string }) => p.recordingId)).toHaveLength(2);
    expect(await recordedClips(page), 'the original keeps both clips').toBe(2);
    await expectIntegrity(page);
  });
});

// ---------------------------------------------------------------------------------------------
// 8. «Видалити всі дані» and restoring a backup
// ---------------------------------------------------------------------------------------------

/** Moves inside the running app the way a link does, without a page load. */
async function spaGo(page: Page, path: string): Promise<void> {
  await page.evaluate((to) => {
    history.pushState({}, '', to);
    dispatchEvent(new PopStateEvent('popstate', { state: {} }));
  }, path);
  await expect.poll(() => new URL(page.url()).pathname).toBe(path);
}

async function localStorageKeys(page: Page): Promise<string[]> {
  return page.evaluate(() => Object.keys(localStorage).sort());
}

/** One item in every list, a photo, a profile and a kid-home tile of each kind. */
async function seedEverything(page: Page) {
  const seeded = await seedThreeSupports(page);
  await addProfile(page, 'Марійка');
  await SECTIONS[3].create(page);
  await SECTIONS[4].create(page);
  await SECTIONS[5].create(page);
  await addPhoto(page, 'Моя мама');
  await page.goto('/kid/setup');
  await addAllTiles(page, seeded);
  await page
    .getByRole('button', { name: 'Ігри' })
    .first()
    .click()
    .catch(() => undefined);
  return seeded;
}

async function eraseEverything(page: Page): Promise<void> {
  await page.goto('/settings');
  await page.getByRole('button', { name: 'Видалити всі дані' }).click();
  const dialog = page.getByRole('dialog', { name: 'Видалити всі дані?' });
  await dialog.getByLabel('Введіть ВИДАЛИТИ для підтвердження').fill('ВИДАЛИТИ');
  await dialog.getByRole('button', { name: 'Видалити всі дані' }).click();
  await expect(page.getByText('Усі локальні дані видалено.')).toBeVisible();
}

test.describe('erasing all data', () => {
  test('every list is empty at once, without a reload, and adding works right after', async ({
    page,
  }) => {
    test.slow();
    await seedEverything(page);
    await eraseEverything(page);
    for (const store of STORES) {
      if (store !== 'settings') expect(await count(page, store), store).toBe(0);
    }

    // Walk through the lists inside the running app: nothing may show stale items.
    for (const section of SECTIONS) {
      await spaGo(page, section.list);
      await expect(page.locator('main')).not.toBeEmpty();
      await expect(
        page.locator('app-board-card, app-story-card, .saved, .saved-card, article.saved-card'),
        `${section.label} after erasing`,
      ).toHaveCount(0);
    }
    await spaGo(page, '/symbols');
    await expect(page.getByRole('list', { name: 'Збережені символи' })).toHaveCount(0);
    await spaGo(page, '/settings');
    await expect(page.getByRole('button', { name: /Видалити профіль/ })).toHaveCount(0);

    // Adding right after the wipe: every kind works and the database is consistent.
    for (const section of SECTIONS) {
      const id = await section.create(page);
      await page.goto(section.list);
      await expect(section.row(page, id)).toBeVisible();
    }
    await addProfile(page, 'Нова дитина');
    await expectIntegrity(page);
  });

  test('«Видалити всі дані» also clears the kid home setup and other saved settings', async ({
    page,
  }) => {
    test.slow();
    await seedEverything(page);
    const before = await localStorageKeys(page);
    expect(before, 'the kid home is saved in the browser').toContain('vs-ua-kid-home');
    await eraseEverything(page);

    // The dialog promises that settings are erased too. Look at what is really left.
    await spaGo(page, '/kid/setup');
    await expect(page.getByRole('heading', { level: 1, name: 'Дитячий екран' })).toBeVisible();
    await page.waitForTimeout(500);
    await expect(page.locator('.selected-item'), 'kid home tiles after erasing').toHaveCount(0);
    expect(await localStorageKeys(page), 'localStorage after erasing').not.toContain(
      'vs-ua-kid-home',
    );
  });
});

async function downloadBackup(page: Page): Promise<string> {
  await page.goto('/settings');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Зберегти резервну копію' }).click(),
  ]);
  return (await download.path())!;
}

async function importBackup(page: Page, file: string, mode: 'merge' | 'replace'): Promise<void> {
  await page.goto('/settings');
  await page.locator('input[type="file"][aria-label="Файл резервної копії"]').setInputFiles(file);
  const dialog = page.getByRole('dialog', { name: 'Відновити дані' });
  await expect(dialog).toBeVisible();
  if (mode === 'merge') {
    await dialog.getByRole('button', { name: 'Об’єднати' }).click();
  } else {
    await dialog.getByRole('button', { name: 'Замінити все' }).click();
    await dialog.getByLabel('Введіть ЗАМІНИТИ для підтвердження').fill('ЗАМІНИТИ');
    await dialog.getByRole('button', { name: 'Підтвердити заміну' }).click();
  }
  await expect(
    page.getByText(mode === 'merge' ? 'Дані об’єднано.' : 'Дані відновлено.'),
  ).toBeVisible();
}

test.describe('restoring a backup', () => {
  test('replace: lists show only what the backup holds, without a reload, and adding works', async ({
    page,
  }) => {
    test.slow();
    const seeded = await seedThreeSupports(page);
    const backup = await downloadBackup(page);

    // Things made after the backup: they must vanish with «Замінити все».
    await SECTIONS[3].create(page);
    await SECTIONS[4].create(page);
    await SECTIONS[5].create(page);
    await addProfile(page, 'Марійка');
    const extraBoard = await SECTIONS[0].create(page);

    await importBackup(page, backup, 'replace');
    const after = await dumpDb(page);
    expect(after.boards.map((b) => b.id)).toEqual([seeded.boardId]);
    expect(after.stories.map((b) => b.id)).toEqual([seeded.storyId]);
    expect(after.talkBoards.map((b) => b.id)).toEqual([seeded.talkId]);
    expect(after.scales).toHaveLength(0);
    expect(after.passports).toHaveLength(0);
    expect(after.keyringSets).toHaveLength(0);
    expect(after.childProfiles).toHaveLength(0);
    await expect(page.getByRole('button', { name: /Видалити профіль/ })).toHaveCount(0);

    // In-app navigation shows the restored state at once.
    await spaGo(page, '/');
    await expect(page.locator('app-board-card')).toHaveCount(1);
    await expect(SECTIONS[0].row(page, extraBoard)).toHaveCount(0);
    await spaGo(page, '/scales');
    await expect(page.locator('.saved-card')).toHaveCount(0);
    await spaGo(page, '/keyrings');
    await expect(page.locator('.saved-card')).toHaveCount(0);

    for (const section of SECTIONS) {
      const id = await section.create(page);
      await page.goto(section.list);
      await expect(section.row(page, id)).toBeVisible();
    }
    await expectIntegrity(page);
  });

  test('merge: restoring the same backup twice adds no duplicates', async ({ page }) => {
    test.slow();
    await seedThreeSupports(page);
    await SECTIONS[3].create(page);
    await SECTIONS[5].create(page);
    await SECTIONS[4].create(page);
    const backup = await downloadBackup(page);
    const before = await dumpDb(page);

    await importBackup(page, backup, 'merge');
    await importBackup(page, backup, 'merge');
    const after = await dumpDb(page);
    for (const store of STORES) {
      if (store === 'settings') continue;
      expect(after[store].length, `${store} after merging the same backup twice`).toBe(
        before[store].length,
      );
    }
    await expectIntegrity(page);
  });

  test('merge after deleting an item brings it back once, and deleting it again works', async ({
    page,
  }) => {
    test.slow();
    const seeded = await seedThreeSupports(page);
    const backup = await downloadBackup(page);
    await page.goto('/');
    await deleteItem(page, SECTIONS[0], seeded.boardId);
    await expect(SECTIONS[0].row(page, seeded.boardId)).toHaveCount(0);

    await importBackup(page, backup, 'merge');
    await spaGo(page, '/');
    await expect(SECTIONS[0].row(page, seeded.boardId)).toBeVisible();
    await expect(page.locator('app-board-card')).toHaveCount(1);
    await deleteItem(page, SECTIONS[0], seeded.boardId);
    await expect(page.locator('app-board-card')).toHaveCount(0);
    await expectIntegrity(page);
  });
});
