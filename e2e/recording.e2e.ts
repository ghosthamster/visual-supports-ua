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
              : Promise.resolve({ getTracks: () => [{ stop: () => undefined }] }),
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
    },
    { wav: WAV_BASE64, mode: mic },
  );
  return { spoken, played };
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
  await expect(async () => {
    await show.getByRole('button', { name: 'я', exact: true }).click();
    expect(played).toContain('blob:');
  }).toPass();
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
  await dialog.getByRole('button', { name: 'Скасувати' }).click();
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
  await expect(async () => {
    await show.getByRole('button', { name: /^Рівень 2:/ }).click();
    expect(played).toContain('blob:');
  }).toPass();
  expect(spoken).toEqual([]);
  await page.keyboard.press('Escape');

  expect(await recordingCount(page)).toBe(1);
  await page.goto('/scales');
  page.once('dialog', (confirmation) => confirmation.accept());
  await page
    .getByRole('button', { name: /Видалити/ })
    .first()
    .click();
  await expect.poll(() => recordingCount(page)).toBe(0);
});
