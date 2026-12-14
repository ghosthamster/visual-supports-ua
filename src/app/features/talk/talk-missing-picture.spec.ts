import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '../../app.routes';
import { TalkBoardRepository } from '../../core/services/talk-board-repository';
import { setupTestDb } from '../../core/services/test-db';
import type { TalkBoard } from '../../core/talk-board';
import { TalkEditor } from './talk-editor';
import { TalkPrint } from './talk-print';
import { TalkShow } from './talk-show';

/**
 * A backup can bring a talk cell whose picture is not in the file (or on this device). The cell
 * keeps its label and recording; every view must then show a clean label-only tile: no broken
 * image, no «?» placeholder, no console error.
 */
const board: TalkBoard = {
  id: 'talk-1',
  title: 'Урок',
  size: '2×2',
  cells: [{ symbolId: 'photo:gone', label: 'малювати', recordingId: 'clip' }, null, null, null],
  sound: false,
  sentence: false,
  createdAt: 1,
  updatedAt: 100,
};

describe('a talk cell whose picture is missing', () => {
  let consoleError: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  function expectLabelOnly(root: HTMLElement) {
    expect(root.querySelector('img')).toBeNull();
    expect(root.querySelector('.pictogram-placeholder')).toBeNull();
    expect(root.textContent).toContain('малювати');
    expect(consoleError).not.toHaveBeenCalled();
  }

  it('is a label-only tile in the child view, and still speaks when tapped', async () => {
    const db = setupTestDb();
    const fixture = TestBed.createComponent(TalkShow);
    fixture.componentRef.setInput('board', board);
    fixture.componentRef.setInput('images', new Map<string, string>());
    await fixture.whenStable();
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;

    expectLabelOnly(root);
    const card = root.querySelector<HTMLButtonElement>('app-symbol-card button')!;
    expect(card.classList).toContain('is-label-only');
    expect(card.getAttribute('aria-label')).toBe('малювати');
    card.click();
    fixture.detectChanges();
    expect(root.querySelector('output')?.textContent).toBe('малювати');
    await db.delete();
  });

  it('is a label-only tile on the printed board', async () => {
    const fixture = TestBed.createComponent(TalkPrint);
    fixture.componentRef.setInput('board', board);
    fixture.componentRef.setInput('images', new Map<string, string>());
    await fixture.whenStable();
    fixture.detectChanges();
    expectLabelOnly(fixture.nativeElement);
  });

  it('is a label-only tile in the editor, where it can still be edited', async () => {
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

    const cells = root.querySelector<HTMLElement>('.grid')!;
    expect(cells.querySelector('img')).toBeNull();
    expect(cells.querySelector('.pictogram-placeholder')).toBeNull();
    const card = cells.querySelector<HTMLButtonElement>('app-symbol-card button')!;
    expect(card.classList).toContain('is-label-only');
    expect(card.textContent).toContain('малювати');
    expect(consoleError).not.toHaveBeenCalled();
  });
});
