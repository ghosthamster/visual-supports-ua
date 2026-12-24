import type { Page } from '@playwright/test';
import type { Board } from '../src/app/core/models';
import { COLOUR_PNG } from './fixtures';

export interface ScheduleStep {
  label?: string;
  /** A photo of the teacher's own: any picture will do. */
  photo?: boolean;
}

/** Stores a schedule with photos, as the board editor would. Open a page of the app first. */
export async function storeSchedule(
  page: Page,
  id: string,
  title: string,
  steps: ScheduleStep[],
): Promise<void> {
  const now = Date.now();
  const board: Board = {
    id,
    type: 'schedule',
    title,
    items: steps.map(({ label, photo }, i) => ({
      symbolId: photo ? `photo:${id}-${i}` : null,
      label,
      done: false,
    })),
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
