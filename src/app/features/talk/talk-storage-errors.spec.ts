import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { routes } from '../../app.routes';
import { TalkBoardRepository } from '../../core/services/talk-board-repository';
import { STORAGE_FULL_MESSAGE, STORAGE_UNAVAILABLE_MESSAGE } from '../../core/storage-errors';
import type { TalkBoard } from '../../core/talk-board';
import { button } from '../library/test-controls';

const board: TalkBoard = {
  id: 'talk-1',
  title: 'Урок',
  size: '2×2',
  cells: [null, null, null, null],
  sound: false,
  sentence: false,
  createdAt: 1,
  updatedAt: 100,
};

/** As Dexie reports it: its own error outside, the browser's error on `inner`. */
const wrapped = (name: string) =>
  Object.assign(new Error('Transaction aborted'), {
    name: 'AbortError',
    inner: Object.assign(new Error(name), { name }),
  });

async function open(url: string, repo: object) {
  TestBed.configureTestingModule({
    providers: [
      provideRouter(routes),
      { provide: TalkBoardRepository, useValue: { boards: of([board]), ...repo } },
    ],
  });
  const harness = await RouterTestingHarness.create();
  await harness.navigateByUrl(url);
  const settle = async () => {
    await harness.fixture.whenStable();
    harness.detectChanges();
  };
  await settle();
  const root = harness.routeNativeElement!;
  const alert = () => root.querySelector('p[role="alert"]')?.textContent?.trim();
  return { root, alert, settle };
}

describe('communication boards when the storage fails', () => {
  it('the editor says the disk is full instead of a general save error', async () => {
    const { root, alert, settle } = await open('/talk/talk-1', {
      get: async () => board,
      pictures: async () => new Map(),
      save: vi.fn().mockRejectedValue(wrapped('QuotaExceededError')),
    });
    const title = root.querySelector<HTMLInputElement>('input.vs-control')!;
    title.value = 'Нова назва';
    title.dispatchEvent(new Event('change'));
    await settle();
    expect(alert()).toBe(STORAGE_FULL_MESSAGE);
  });

  it.each(['/talk/talk-1', '/talk/talk-1/show'])('%s says the storage is closed', async (url) => {
    const { alert } = await open(url, {
      get: vi.fn().mockRejectedValue(wrapped('DatabaseClosedError')),
    });
    expect(alert()).toBe(STORAGE_UNAVAILABLE_MESSAGE);
  });

  it('the list says the disk is full when a new board cannot be stored', async () => {
    const { root, alert, settle } = await open('/talk', {
      create: vi.fn().mockRejectedValue(wrapped('QuotaExceededError')),
    });
    button(root, '+ Порожня дошка').click();
    await settle();
    expect(alert()).toBe(STORAGE_FULL_MESSAGE);
  });
});
