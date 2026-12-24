import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

/** A short silent mono 8-bit WAV that Chromium really decodes. */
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

type Mic = 'ok' | 'denied' | 'none';

/**
 * Replaces the microphone and MediaRecorder with fakes, and records every Web Speech utterance
 * and every audio source the page starts playing.
 */
async function mockMedia(page: Page, mic: Mic = 'ok') {
  const spoken: string[] = [];
  const played: string[] = [];
  await page.exposeFunction('recordSpoken', (text: string) => spoken.push(text));
  await page.exposeFunction('recordPlayed', (src: string) => played.push(src));
  await page.addInitScript(
    ({ wav, mode }) => {
      Object.defineProperty(window, 'speechSynthesis', {
        value: Object.assign(new EventTarget(), {
          getVoices: () => [{ lang: 'uk-UA' }],
          cancel: () => undefined,
          speak: (u: SpeechSynthesisUtterance) => Reflect.get(window, 'recordSpoken')(u.text),
        }),
      });
      Object.defineProperty(window, 'SpeechSynthesisUtterance', {
        value: class {
          constructor(public text: string) {}
        },
      });
      const play = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
        Reflect.get(window, 'recordPlayed')(this.src.slice(0, 5));
        return play.call(this);
      };
      const micStops = (): number => Reflect.get(window, '__tracksStopped') ?? 0;
      if (mode === 'none') {
        Reflect.deleteProperty(window, 'MediaRecorder');
        return;
      }
      Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: {
          getUserMedia: () =>
            mode === 'denied'
              ? Promise.reject(new DOMException('denied', 'NotAllowedError'))
              : Promise.resolve({
                  getTracks: () => [
                    {
                      stop: () => {
                        Reflect.set(window, '__tracksStopped', micStops() + 1);
                      },
                    },
                  ],
                }),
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
          Reflect.set(window, '__recorder', this);
        }
        stop() {
          this.state = 'inactive';
          const bytes = Uint8Array.from(atob(wav), (c) => c.charCodeAt(0));
          this.ondataavailable?.({ data: new Blob([bytes], { type: 'audio/wav' }) });
          this.onstop?.();
        }
      }
      Object.defineProperty(window, 'MediaRecorder', { value: FakeRecorder, configurable: true });
    },
    { wav: WAV_BASE64, mode: mic },
  );
  return { spoken, played };
}

/** A call or an unplugged microphone: the recorder stops although nobody asked it to. */
async function loseMicrophone(page: Page): Promise<void> {
  await page.evaluate(() => Reflect.get(window, '__recorder').stop());
}

/** How many microphone tracks the page has released so far. */
function tracksStopped(page: Page): Promise<number> {
  return page.evaluate(() => Reflect.get(window, '__tracksStopped') ?? 0);
}

/** Bumps every saved board's `updatedAt`, as another tab saving it would. */
async function touchBoards(page: Page, store: 'talkBoards' | 'scales'): Promise<void> {
  await page.evaluate(
    (name) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('visual-supports-ua');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction(name, 'readwrite');
          const objects = tx.objectStore(name);
          objects.getAll().onsuccess = (event) => {
            for (const item of (event.target as IDBRequest).result) {
              objects.put({ ...item, updatedAt: item.updatedAt + 5000 });
            }
          };
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        };
      }),
    store,
  );
}

/** How many talk cells and scale levels the saved data says have a recording. */
async function savedRecordingRefs(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      new Promise<number>((resolve, reject) => {
        const open = indexedDB.open('visual-supports-ua');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction(['talkBoards', 'scales']);
          let refs = 0;
          const count = (items: { recordingId?: string }[]) =>
            (refs += items.filter((item) => item?.recordingId).length);
          tx.objectStore('talkBoards').getAll().onsuccess = (event) =>
            (event.target as IDBRequest).result.forEach((board: { cells: never[] }) =>
              count(board.cells),
            );
          tx.objectStore('scales').getAll().onsuccess = (event) =>
            (event.target as IDBRequest).result.forEach((scale: { levels: never[] }) =>
              count(scale.levels),
            );
          tx.oncomplete = () => resolve(refs);
        };
      }),
  );
}

async function recordingCount(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      new Promise<number>((resolve, reject) => {
        const open = indexedDB.open('visual-supports-ua');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          if (!db.objectStoreNames.contains('recordings')) return resolve(-1);
          const count = db.transaction('recordings').objectStore('recordings').count();
          count.onsuccess = () => resolve(count.result);
        };
      }),
  );
}

async function openTalkEditor(page: Page) {
  await page.goto('/talk');
  await page.getByRole('button', { name: 'Базові слова' }).click();
  await expect(page.getByLabel('Назва дошки')).toBeVisible();
}

// Hold the repository's audio header read so the stopped clip is still being persisted.
async function delayClipStore(page: Page) {
  await page.addInitScript(() => {
    const read = Blob.prototype.arrayBuffer;
    Blob.prototype.arrayBuffer = async function () {
      if (this.size === 12 && !this.type) {
        await new Promise<void>((resolve) => Reflect.set(window, 'finishClipRead', resolve));
      }
      return read.call(this);
    };
  });
  return async () => {
    await page.waitForFunction(() => !!Reflect.get(window, 'finishClipRead'));
    await page.evaluate(() => Reflect.get(window, 'finishClipRead')());
  };
}

test('talk: Save waits for a stopped recording to be stored', async ({ page }) => {
  await mockMedia(page);
  const finish = await delayClipStore(page);
  await openTalkEditor(page);
  await page.getByRole('button', { name: 'Клітинка 1, я' }).click();
  const dialog = page.getByRole('dialog', { name: 'Клітинка 1' });
  await dialog.getByRole('button', { name: 'Записати голос: я' }).click();
  await dialog.getByRole('button', { name: 'Зупинити запис' }).click();
  const save = dialog.getByRole('button', { name: 'Зберегти' });
  await expect(save).toBeDisabled();
  await finish();
  await expect(dialog.getByRole('button', { name: 'Прослухати' })).toBeFocused();
  await save.click();
  await expect.poll(() => savedRecordingRefs(page)).toBe(1);
});

test('story: wait for a stopped clip, play it once, and keep undo audio out of storage', async ({
  page,
}) => {
  const { spoken, played } = await mockMedia(page);
  const finish = await delayClipStore(page);
  await page.goto('/stories');
  await page.getByRole('button', { name: /^Я мию руки/ }).click();
  await page.getByRole('checkbox', { name: /Читати сторінки/ }).check();
  const first = page.getByRole('group', { name: 'Власний голос: сторінка 1', exact: true });
  await first.getByRole('button', { name: /Записати голос/ }).click();
  await first.getByRole('button', { name: 'Зупинити запис' }).click();
  await page.getByRole('link', { name: 'Читати', exact: true }).click();
  await finish();
  await expect(page.getByRole('button', { name: 'Прочитати сторінку 1 вголос' })).toBeVisible();
  await expect.poll(() => played.filter((src) => src === 'blob:')).toHaveLength(1);
  expect(spoken).toEqual([]);
  await page.keyboard.press('Escape');
  await first.getByRole('button', { name: 'Видалити запис' }).click();
  await expect.poll(() => recordingCount(page)).toBe(0);
  await page.getByRole('button', { name: 'Скасувати останню зміну' }).click();
  await expect.poll(() => recordingCount(page)).toBe(1);
  await page.reload();
  await expect(first.getByRole('button', { name: 'Прослухати' })).toBeVisible();
});

test('scale: navigation waits for the stopped clip and its level to be saved', async ({ page }) => {
  await mockMedia(page);
  const finish = await delayClipStore(page);
  await page.goto('/scales');
  await page.getByRole('button', { name: /^Мій голос/ }).click();
  const level = page.getByRole('group', { name: /Власний голос: рівень 5/ });
  await level.getByRole('button', { name: /Записати голос/ }).click();
  await level.getByRole('button', { name: 'Зупинити запис' }).click();
  await expect(page.getByLabel('Кількість рівнів')).toBeDisabled();
  await expect(page.getByText('Зберігаємо…')).toBeVisible();
  await page.getByRole('link', { name: 'Показати дитині' }).click();
  await finish();
  await expect(page.getByRole('dialog', { name: /Мій голос/ })).toBeVisible();
  expect(await savedRecordingRefs(page)).toBe(1);
});

test('talk: record, play back, save, hear it in show mode, re-record and delete', async ({
  page,
}) => {
  const { spoken, played } = await mockMedia(page);
  await openTalkEditor(page);
  await page.getByRole('button', { name: 'Клітинка 1, я' }).click();
  const dialog = page.getByRole('dialog', { name: 'Клітинка 1' });
  await dialog.getByRole('button', { name: 'Записати голос: я' }).click();
  await expect(dialog.getByRole('timer')).toContainText('Іде запис');
  await dialog.getByRole('button', { name: 'Зупинити запис' }).click();
  await expect(dialog.getByRole('button', { name: 'Прослухати' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Прослухати' }).click();
  await expect.poll(() => played).toContain('blob:');
  await dialog.getByRole('button', { name: 'Зберегти' }).click();
  await expect(page.getByText('✓ Збережено')).toBeVisible();
  expect(await recordingCount(page)).toBe(1);

  await page.reload();
  await page.getByRole('button', { name: 'Показати дитині' }).click();
  const show = page.getByRole('dialog', { name: /Режим показу/ });
  played.length = 0;
  // The very first tap, no retries: the recording is preloaded, or the tap waits for it.
  await show.getByRole('button', { name: 'я', exact: true }).click();
  await expect.poll(() => played).toContain('blob:');
  expect(spoken).not.toContain('я');
  await page.keyboard.press('Escape');

  // Delete the recording: the word is read by the device voice again.
  await page.getByRole('button', { name: 'Клітинка 1, я' }).click();
  await dialog.getByRole('button', { name: 'Видалити запис' }).click();
  await expect(dialog.getByRole('button', { name: 'Записати голос: я' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Зберегти' }).click();
  await expect(page.getByText('✓ Збережено')).toBeVisible();
  await expect.poll(() => recordingCount(page)).toBe(0);
  await page.getByRole('button', { name: 'Показати дитині' }).click();
  await show.getByRole('button', { name: 'я', exact: true }).click();
  await expect.poll(() => spoken).toContain('я');
});

test('talk: a recording made in a cancelled dialog is thrown away', async ({ page }) => {
  await mockMedia(page);
  await openTalkEditor(page);
  await page.getByRole('button', { name: 'Клітинка 1, я' }).click();
  const dialog = page.getByRole('dialog', { name: 'Клітинка 1' });
  await dialog.getByRole('button', { name: 'Записати голос: я' }).click();
  await dialog.getByRole('button', { name: 'Зупинити запис' }).click();
  await expect(dialog.getByRole('button', { name: 'Прослухати' })).toBeVisible();
  expect(await recordingCount(page)).toBe(1);
  // It is asked about first, also when Escape is pressed again and again.
  const ask = page.getByRole('dialog', { name: 'Закрити без запису?' });
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press('Escape');
    await expect(ask).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(ask).toBeHidden();
    await expect(dialog).toBeVisible();
  }
  expect(await recordingCount(page)).toBe(1);
  await dialog.getByRole('button', { name: 'Скасувати' }).click();
  await ask.getByRole('button', { name: 'Закрити без запису' }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(() => recordingCount(page)).toBe(0);
});

test('talk: refused microphone and unsupported browser show friendly messages', async ({
  page,
}) => {
  await mockMedia(page, 'denied');
  await openTalkEditor(page);
  await page.getByRole('button', { name: 'Клітинка 1, я' }).click();
  const dialog = page.getByRole('dialog', { name: 'Клітинка 1' });
  await dialog.getByRole('button', { name: 'Записати голос: я' }).click();
  await expect(dialog.getByRole('alert')).toContainText('Немає дозволу на мікрофон');
  expect(await recordingCount(page)).toBe(0);
});

test('talk: a browser without MediaRecorder says so', async ({ page }) => {
  await mockMedia(page, 'none');
  await openTalkEditor(page);
  await page.getByRole('button', { name: 'Клітинка 1, я' }).click();
  const dialog = page.getByRole('dialog', { name: 'Клітинка 1' });
  await dialog.getByRole('button', { name: 'Записати голос: я' }).click();
  await expect(dialog.getByRole('alert')).toContainText('не вміє записувати звук');
});

test('scale: record a level, hear it in show mode, and it goes with the scale', async ({
  page,
}) => {
  const { spoken, played } = await mockMedia(page);
  await page.goto('/scales');
  await page.getByRole('button', { name: /^Мій голос/ }).click();
  await page.waitForURL(/\/scales\/[^/]+$/);
  const level = page.getByRole('group', { name: /Власний голос: рівень 2/ });
  await level.getByRole('button', { name: /Записати голос/ }).click();
  await level.getByRole('button', { name: 'Зупинити запис' }).click();
  await expect(level.getByRole('button', { name: 'Прослухати' })).toBeVisible();
  await expect(page.getByText('✓ Збережено')).toBeVisible();

  await page.reload();
  await expect(
    page
      .getByRole('group', { name: /Власний голос: рівень 2/ })
      .getByRole('button', { name: 'Видалити запис' }),
  ).toBeVisible();
  await page.getByRole('link', { name: 'Показати дитині' }).click();
  const show = page.getByRole('dialog', { name: /Мій голос/ });
  await show.getByRole('button', { name: /^Рівень 2:/ }).click();
  await expect.poll(() => played).toContain('blob:');
  expect(spoken).toEqual([]);
  await page.keyboard.press('Escape');

  expect(await recordingCount(page)).toBe(1);
  await page.goto('/scales');
  await page
    .getByRole('button', { name: /Видалити/ })
    .first()
    .click();
  await page
    .getByRole('dialog', { name: /^Видалити шкалу/ })
    .getByRole('button', { name: 'Видалити', exact: true })
    .click();
  await expect.poll(() => recordingCount(page)).toBe(0);
});

test('talk: closing the dialog (Escape) during a recording releases the microphone and keeps nothing', async ({
  page,
}) => {
  await mockMedia(page);
  await openTalkEditor(page);
  await page.getByRole('button', { name: 'Клітинка 1, я' }).click();
  const dialog = page.getByRole('dialog', { name: 'Клітинка 1' });
  await dialog.getByRole('button', { name: 'Записати голос: я' }).click();
  await expect(dialog.getByRole('timer')).toContainText('Іде запис');
  await expect(dialog.getByRole('status')).toHaveText('Запис почався');
  expect(await tracksStopped(page)).toBe(0);

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect.poll(() => tracksStopped(page)).toBe(1);

  // The next card starts clean: nothing from the cancelled recording is attached or stored.
  await page.getByRole('button', { name: /^Клітинка 2,/ }).click();
  const next = page.getByRole('dialog', { name: 'Клітинка 2' });
  await expect(next.getByRole('button', { name: /^Записати голос/ })).toBeVisible();
  await expect(next.getByRole('timer')).toHaveCount(0);
  await next.getByRole('button', { name: 'Зберегти' }).click();
  await expect(page.getByText('✓ Збережено')).toBeVisible();
  expect(await recordingCount(page)).toBe(0);
});

test('talk: a failed save never deletes the saved recording, and an abandoned new one is thrown away', async ({
  page,
}) => {
  await mockMedia(page);
  await openTalkEditor(page);
  await page.getByRole('button', { name: 'Клітинка 1, я' }).click();
  const dialog = page.getByRole('dialog', { name: 'Клітинка 1' });
  await dialog.getByRole('button', { name: 'Записати голос: я' }).click();
  await dialog.getByRole('button', { name: 'Зупинити запис' }).click();
  await dialog.getByRole('button', { name: 'Зберегти' }).click();
  await expect.poll(() => savedRecordingRefs(page)).toBe(1);
  expect(await recordingCount(page)).toBe(1);

  // Re-record, but the board was changed elsewhere meanwhile, so the save is refused.
  await page.getByRole('button', { name: 'Клітинка 1, я' }).click();
  await dialog.getByRole('button', { name: 'Перезаписати' }).click();
  await dialog.getByRole('button', { name: 'Зупинити запис' }).click();
  await expect(dialog.getByRole('status')).toHaveText(
    'Запис готовий. Щоб він лишився на дошці, натисніть «Зберегти».',
  );
  await touchBoards(page, 'talkBoards');
  await dialog.getByRole('button', { name: 'Зберегти' }).click();
  await expect(page.getByRole('alert').first()).toContainText('вже змінено');
  // Both clips are still there: the old one is the saved board's, the new one is not lost yet.
  expect(await recordingCount(page)).toBe(2);

  // Leaving without saving drops only the clip nobody saved.
  await page.getByRole('link', { name: '← Усі дошки спілкування' }).click();
  await page
    .getByRole('dialog', { name: 'Вийти без збереження?' })
    .getByRole('button', { name: 'Вийти' })
    .click();
  await expect.poll(() => recordingCount(page)).toBe(1);
});

test('scale: leaving the page during a recording releases the microphone', async ({ page }) => {
  await mockMedia(page);
  await page.goto('/scales');
  await page.getByRole('button', { name: /^Мій голос/ }).click();
  await page.waitForURL(/\/scales\/[^/]+$/);
  const level = page.getByRole('group', { name: /Власний голос: рівень 2/ });
  await level.getByRole('button', { name: /Записати голос/ }).click();
  await expect(level.getByRole('timer')).toContainText('Іде запис');
  await page.goBack();
  await expect.poll(() => tracksStopped(page)).toBe(1);
  expect(await recordingCount(page)).toBe(0);
});

test('scale: a refused save keeps the saved recording of the level', async ({ page }) => {
  await mockMedia(page);
  await page.goto('/scales');
  await page.getByRole('button', { name: /^Мій голос/ }).click();
  await page.waitForURL(/\/scales\/[^/]+$/);
  const level = page.getByRole('group', { name: /Власний голос: рівень 2/ });
  await level.getByRole('button', { name: /Записати голос/ }).click();
  await level.getByRole('button', { name: 'Зупинити запис' }).click();
  await expect.poll(() => savedRecordingRefs(page)).toBe(1);
  expect(await recordingCount(page)).toBe(1);

  await touchBoards(page, 'scales');
  await level.getByRole('button', { name: 'Видалити запис' }).click();
  await expect(page.getByRole('alert').first()).toContainText('вже змінено');
  expect(await recordingCount(page)).toBe(1);
});

test('backup: a copy with voice recordings says that they are included', async ({ page }) => {
  await mockMedia(page);
  await openTalkEditor(page);
  await page.getByRole('button', { name: 'Клітинка 1, я' }).click();
  const dialog = page.getByRole('dialog', { name: 'Клітинка 1' });
  await dialog.getByRole('button', { name: 'Записати голос: я' }).click();
  await dialog.getByRole('button', { name: 'Зупинити запис' }).click();
  await dialog.getByRole('button', { name: 'Зберегти' }).click();
  await expect.poll(() => savedRecordingRefs(page)).toBe(1);

  await page.goto('/settings');
  await expect(page.locator('#backup').locator('..')).toContainText('записи вашого голосу');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Зберегти резервну копію' }).click();
  const file = JSON.parse(
    await (
      await (await download).createReadStream()
    )
      .toArray()
      .then((chunks) => Buffer.concat(chunks as Buffer[]).toString('utf8')),
  );
  expect(file.recordingsIncluded).toBe(true);
  expect(file.recordings).toHaveLength(1);
  await expect(
    page.getByRole('status').filter({ hasText: 'разом із записами голосу (1)' }),
  ).toBeVisible();
});

/** Stores a clip that nothing uses, made long ago, as an editor closed without saving leaves it. */
async function storeOldUnusedClip(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('visual-supports-ua');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction('recordings', 'readwrite');
          tx.objectStore('recordings').put({
            id: 'lost-clip',
            blob: new Blob([new Uint8Array(1500)], { type: 'audio/webm' }),
            mimeType: 'audio/webm',
            durationMs: 1000,
            createdAt: 1,
          });
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        };
      }),
  );
}

test('the start-up sweep removes an old unused clip only when no other tab is open', async ({
  page,
  context,
}) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await storeOldUnusedClip(page);

  // A second tab starts while the first is open: its editor could hold that clip, so it stays.
  const second = await context.newPage();
  await second.goto('/');
  await expect(second.getByRole('heading', { level: 1 })).toBeVisible();
  await second.waitForTimeout(1000);
  expect(await recordingCount(second)).toBe(1);

  // With every tab closed, the next start sweeps it.
  await second.close();
  await page.close();
  const third = await context.newPage();
  await third.goto('/');
  await expect.poll(() => recordingCount(third)).toBe(0);
});

test('scale: an interrupted re-recording leaves the good one until the teacher chooses', async ({
  page,
}) => {
  await mockMedia(page);
  await page.goto('/scales');
  await page.getByRole('button', { name: /^Мій голос/ }).click();
  await page.waitForURL(/\/scales\/[^/]+$/);
  const level = page.getByRole('group', { name: /Власний голос: рівень 2/ });
  const clips = () =>
    page.evaluate(
      () =>
        new Promise<string[]>((resolve) => {
          const open = indexedDB.open('visual-supports-ua');
          open.onsuccess = () => {
            const keys = open.result.transaction('recordings').objectStore('recordings');
            keys.getAllKeys().onsuccess = (event) => {
              open.result.close();
              resolve((event.target as IDBRequest).result);
            };
          };
        }),
    );
  await level.getByRole('button', { name: /Записати голос/ }).click();
  await level.getByRole('button', { name: 'Зупинити запис' }).click();
  await expect(page.getByText('✓ Збережено')).toBeVisible();
  const good = await clips();
  expect(good).toHaveLength(1);

  await level.getByRole('button', { name: 'Перезаписати' }).click();
  await expect(level.getByRole('timer')).toBeVisible();
  await loseMicrophone(page);
  await expect(level.getByRole('alert')).toContainText('Попередній запис лишився без змін');
  await expect(level.getByRole('button', { name: 'Прослухати уривок' })).toBeFocused();
  expect(await clips()).toEqual(good);
  await level.getByRole('button', { name: 'Залишити попередній запис' }).click();
  await expect(level.getByRole('button', { name: 'Прослухати' })).toBeFocused();
  expect(await clips()).toEqual(good);

  // Taken on purpose, the fragment replaces the clip, and the old one leaves no orphan.
  await level.getByRole('button', { name: 'Перезаписати' }).click();
  await expect(level.getByRole('timer')).toBeVisible();
  await loseMicrophone(page);
  await level.getByRole('button', { name: 'Використати уривок' }).click();
  await expect(level.getByRole('button', { name: 'Перезаписати' })).toBeVisible();
  await expect.poll(async () => (await clips()).length).toBe(1);
  expect(await clips()).not.toEqual(good);
});
