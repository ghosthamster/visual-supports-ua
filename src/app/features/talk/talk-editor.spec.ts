import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { describe, expect, it, vi } from 'vitest';
import { routes } from '../../app.routes';
import { TalkBoardRepository } from '../../core/services/talk-board-repository';
import type { TalkBoard } from '../../core/talk-board';
import { TalkEditor } from './talk-editor';

const board: TalkBoard = {
  id: 'talk-1',
  title: 'Урок',
  size: '2×2',
  cells: [
    { symbolId: 'arasaac:400', label: 'читати' },
    { symbolId: 'arasaac:401', label: 'малювати' },
    null,
    null,
  ],
  sound: false,
  sentence: false,
  createdAt: 1,
  updatedAt: 100,
};

/** Lets the dialog's queued `close` event (a macrotask) run. */
const nextTask = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe('TalkEditor cell dialog', () => {
  it('ignores the queued close event of a previous session once the dialog is reopened', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes),
        {
          provide: TalkBoardRepository,
          useValue: {
            get: vi.fn(async () => board),
            pictures: vi.fn(async () => new Map()),
            save: vi.fn(async (saved: TalkBoard) => saved),
          },
        },
      ],
    });
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/talk/talk-1', TalkEditor);
    await harness.fixture.whenStable();
    harness.detectChanges();
    const root = harness.routeNativeElement!;
    const dialog = root.querySelector('dialog')!;
    const cells = () => root.querySelectorAll<HTMLButtonElement>('.cell app-symbol-card button');
    const label = () => dialog.querySelector<HTMLInputElement>('input.vs-control');
    const cancel = () =>
      Array.from(dialog.querySelectorAll('button')).find((b) => b.textContent?.includes('Скасувати'))!;

    const settle = async () => {
      harness.detectChanges();
      await harness.fixture.whenStable();
      harness.detectChanges();
    };

    cells()[0].click();
    await settle();
    expect(dialog.open).toBe(true);
    expect(label()?.value).toBe('читати');

    // Cancel, then open another cell before the browser has delivered the first `close` event.
    cancel().click();
    cells()[1].click();
    await settle();
    expect(dialog.open).toBe(true);

    await nextTask();
    await settle();

    expect(dialog.open).toBe(true);
    expect(label()?.value).toBe('малювати');
    expect(dialog.querySelector('h2')?.textContent).toContain('Клітинка 2');

    // A genuine close still discards the draft.
    cancel().click();
    await nextTask();
    await settle();
    expect(label()).toBeNull();
  });
});
