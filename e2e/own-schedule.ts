import type { Page } from '@playwright/test';
import type { Board } from '../src/app/core/models';
import { COLOUR_PNG } from './fixtures';

export interface ScheduleStep {
  label?: string;
  heading?: string;
  color?: string;
  /** A photo of the teacher's own: any picture will do. */
  photo?: boolean;
  /** The step has the teacher's voice (the recording itself is not stored). */
  recorded?: boolean;
  done?: boolean;
  cancelled?: true;
  /** Stands in for the cancelled step before it. */
  replaces?: true;
}

/** Stores a schedule with photos, as the board editor would: a week with its `days`. Open a page of the app first. */
export async function storeSchedule(
  page: Page,
  id: string,
  title: string,
  steps: ScheduleStep[],
  type: Board['type'] = 'schedule',
  days?: Board['days'],
): Promise<void> {
  const now = Date.now();
  const board: Board = {
    id,
    type,
    title,
    ...(days && { days }),
    items: steps.map(
      ({ label, heading, color, photo, recorded, done, cancelled, replaces }, i) => ({
        symbolId: photo ? `photo:${id}-${i}` : null,
        label,
        done: !!done,
        ...(heading && { heading }),
        ...(color && { color }),
        ...(recorded && { recordingId: `voice-${i}` }),
        ...(cancelled && { cancelled }),
        ...(replaces && { replaces }),
      }),
    ),
    style: {
      symbolSize: 'M',
      labelPosition: 'below',
      letterCase: 'asTyped',
      fontFamily: 'Nunito',
      boardColor: '#ffffff',
      highContrast: false,
    },
    createdAt: now,
    updatedAt: now,
  };
  await page.evaluate(
    ({ board, png }) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('visual-supports-ua');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const bytes = Uint8Array.from(atob(png), (char) => char.charCodeAt(0));
          const tx = open.result.transaction(['boards', 'symbols'], 'readwrite');
          tx.objectStore('boards').put(board);
          for (const { symbolId } of board.items) {
            if (!symbolId) continue;
            tx.objectStore('symbols').put({
              id: symbolId,
              source: 'photo',
              sourceId: '',
              labelUk: 'моє фото',
              keywords: [],
              attribution: '',
              imageBlob: new Blob([bytes], { type: 'image/png' }),
              imageVersion: '1',
            });
          }
          tx.oncomplete = () => (open.result.close(), resolve());
          tx.onerror = () => reject(tx.error);
        };
      }),
    { board, png: COLOUR_PNG.toString('base64') },
  );
}

/** Changes how a stored board looks, as «Налаштування дошки» would. */
export async function setStyle(page: Page, id: string, style: Partial<Board['style']>) {
  await page.evaluate(
    ([id, style]) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('visual-supports-ua');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction('boards', 'readwrite');
          const boards = tx.objectStore('boards');
          const get = boards.get(id);
          get.onsuccess = () =>
            boards.put({ ...get.result, style: { ...get.result.style, ...style } });
          tx.oncomplete = () => (open.result.close(), resolve());
          tx.onerror = () => reject(tx.error);
        };
      }),
    [id, style] as const,
  );
}
