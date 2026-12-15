import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '../../app.routes';
import type { SymbolRecord } from '../../core/models';
import { TalkBoardRepository } from '../../core/services/talk-board-repository';
import { setupTestDb } from '../../core/services/test-db';
import type { TalkBoard } from '../../core/talk-board';
import { SymbolPicker } from '../symbols/symbol-picker';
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

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => (resolve = done));
  return { promise, resolve };
}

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

  const picture: SymbolRecord = {
    id: 'arasaac:1',
    source: 'arasaac',
    sourceId: '1',
    labelUk: 'малювати',
    keywords: [],
    imageUrl: 'https://example.test/1.png',
    attribution: '',
  };

  async function openEditor(
    missingPictures: (ids: Iterable<string>) => Promise<Set<string>>,
    pictures = [picture],
  ) {
    const shown: TalkBoard = {
      ...board,
      cells: board.cells.map((_, i) => {
        const record = pictures[i];
        return record ? { symbolId: record.id, label: record.labelUk } : null;
      }),
    };
    const save = vi.fn(async (saved: TalkBoard) => ({ ...saved, updatedAt: saved.updatedAt + 1 }));
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes),
        {
          provide: TalkBoardRepository,
          useValue: {
            get: vi.fn(async () => shown),
            pictures: vi.fn(async () => new Map(pictures.map((record) => [record.id, record]))),
            save,
            missingPictures,
          },
        },
      ],
    });
    const harness = await RouterTestingHarness.create();
    const editor = await harness.navigateByUrl('/talk/talk-1', TalkEditor);
    await harness.fixture.whenStable();
    harness.detectChanges();
    const root = harness.routeNativeElement!;
    const rename = (title: string) => {
      const input = root.querySelector<HTMLInputElement>('.title input')!;
      input.value = title;
      input.dispatchEvent(new Event('change'));
    };
    return { harness, editor, root, rename, save };
  }

  it('drops a picture deleted in another tab from the open editor once the board is saved', async () => {
    const { harness, editor, root, rename } = await openEditor(async () => new Set([picture.id]));
    const cell = root.querySelector('#talk-cell-0') as HTMLElement;
    expect(cell.querySelector('img')).not.toBeNull();

    rename('Інший');
    expect(await editor.canLeave()).toBe(true);
    harness.detectChanges();

    expectLabelOnly(cell);
    expect(cell.querySelector('app-symbol-card button')!.classList).toContain('is-label-only');
  });

  it('saves an edit made while checking for deleted pictures', async () => {
    const started = deferred<void>();
    const result = deferred<Set<string>>();
    const { editor, rename, save } = await openEditor(() => {
      started.resolve();
      return result.promise;
    });

    rename('Перша назва');
    await started.promise;
    rename('Друга назва');
    result.resolve(new Set([picture.id]));

    expect(await editor.canLeave()).toBe(true);
    expect(save.mock.calls.map(([saved]) => [saved.title, saved.updatedAt])).toEqual([
      ['Перша назва', board.updatedAt],
      ['Друга назва', board.updatedAt + 1],
    ]);
  });

  it('keeps a picture picked during the check and still drops other missing pictures', async () => {
    const started = deferred<void>();
    const result = deferred<Set<string>>();
    const other = { ...picture, id: 'arasaac:2', sourceId: '2' };
    const { harness, editor, root, rename } = await openEditor(() => {
      started.resolve();
      return result.promise;
    }, [picture, other]);

    rename('Інший');
    await started.promise;
    const picker: SymbolPicker = harness.fixture.debugElement.query(
      By.directive(SymbolPicker),
    ).componentInstance;
    const refreshedUrl = 'https://example.test/refreshed.png';
    picker.picked.emit({ ...picture, imageUrl: refreshedUrl });
    result.resolve(new Set([picture.id, other.id]));

    expect(await editor.canLeave()).toBe(true);
    harness.detectChanges();
    expect(root.querySelector('#talk-cell-0 img')?.getAttribute('src')).toBe(refreshedUrl);
    expectLabelOnly(root.querySelector<HTMLElement>('#talk-cell-1')!);
  });

  it('keeps the successful save status when checking pictures fails', async () => {
    const { harness, editor, root, rename, save } = await openEditor(async () => {
      throw new Error('Picture lookup failed');
    });

    rename('Інший');
    expect(await editor.canLeave()).toBe(true);
    harness.detectChanges();

    expect(save).toHaveBeenCalledOnce();
    expect(root.querySelector('[role="status"]')?.textContent).toContain('Збережено');
    expect(root.querySelector('#talk-cell-0 img')).not.toBeNull();
  });
});
