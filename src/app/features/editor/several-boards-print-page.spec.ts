import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { of } from 'rxjs';
import { routes } from '../../app.routes';
import type { Board, SymbolRecord } from '../../core/models';
import { BoardRepository } from '../../core/services/board-repository';
import { ChildProfileRepository } from '../../core/services/child-profile-repository';
import { SettingsService } from '../../core/services/settings.service';
import { SymbolLibraryService } from '../../core/services/symbol-library.service';

const picture = (id: string): SymbolRecord => ({
  id,
  labelUk: id,
  source: 'photo',
  sourceId: '',
  keywords: [],
  attribution: '',
  imageBlob: new Blob(['png']),
});

const board = (id: string, patch: Partial<Board> = {}, style: Partial<Board['style']> = {}) =>
  ({
    id,
    title: `Дошка ${id}`,
    type: 'choice',
    items: [
      { symbolId: 'water', done: true },
      { symbolId: 'gone', done: false },
    ],
    style: {
      symbolSize: 'M',
      labelPosition: 'below',
      letterCase: 'asTyped',
      fontFamily: 'Nunito',
      highContrast: false,
      boardColor: '#ffffff',
      ...style,
    },
    createdAt: 1,
    updatedAt: 1,
    ...patch,
  }) satisfies Board;

describe('SeveralBoardsPrintPage', () => {
  let harness: RouterTestingHarness;
  const stored = new Map<string, Board>();
  const get = vi.fn(async (id: string) => stored.get(id));
  const library = {
    get: vi.fn(async (id: string) => (id === 'gone' ? undefined : picture(id))),
    acquireObjectUrl: vi.fn(({ id }: SymbolRecord) => `blob:${id}`),
    releaseObjectUrl: vi.fn(),
  };
  const root = () => harness.routeNativeElement!;
  const text = () => root().textContent.replace(/\s+/g, ' ');
  const sheets = () => [...root().querySelectorAll<HTMLElement>('app-print-sheet')];

  async function open(...boards: Board[]): Promise<void> {
    stored.clear();
    for (const entry of boards) stored.set(entry.id, entry);
    await visit(boards.map(({ id }) => id));
  }
  async function visit(ids: string[]): Promise<void> {
    await harness.navigateByUrl(
      `/board/print?${ids.map((id) => `id=${encodeURIComponent(id)}`).join('&')}`,
    );
    await harness.fixture.whenStable();
    harness.detectChanges();
  }

  beforeEach(async () => {
    vi.clearAllMocks();
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes),
        {
          provide: ChildProfileRepository,
          useValue: { profiles: of([{ id: 'kid', displayName: 'Марійка' }]) },
        },
        { provide: BoardRepository, useValue: { boards: of([]), get } },
        { provide: SymbolLibraryService, useValue: library },
        {
          provide: SettingsService,
          useValue: { load: async () => ({ attributionText: 'Авторство символів' }) },
        },
      ],
    });
    harness = await RouterTestingHarness.create();
  });

  it('prints the boards in order with one set of options', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    await open(board('a'), board('b', {}, { printFormat: 'whiteboard' }));
    expect(text()).toContain('Дошок: 2, разом 2 аркуші A4.');
    expect(text()).toContain('Широкі дошки надрукуються боком');
    expect(sheets().map(({ dataset }) => dataset['format'])).toEqual(['a4', 'whiteboard']);
    for (const sheet of sheets()) {
      expect(sheet.classList).toContain('shared-page');
      expect(sheet.textContent).toContain('Авторство символів');
    }
    // The deleted picture leaves an empty place; the tick prints.
    expect(sheets()[0].querySelectorAll('.is-empty')).toHaveLength(1);
    expect(sheets()[0].querySelectorAll('.is-done')).toHaveLength(1);
    root()
      .querySelectorAll<HTMLInputElement>('input')
      .forEach((input) => input.click());
    harness.detectChanges();
    expect(root().querySelector('.crop-mark')).toBeNull();
    expect(root().querySelectorAll('.hide-velcro')).toHaveLength(2);
    root().querySelector<HTMLButtonElement>('[aria-describedby=print-hint]')!.click();
    await vi.waitFor(() => expect(print).toHaveBeenCalledOnce());
  });

  it('leaves out what cannot be printed, and never shows an unknown id', async () => {
    stored.clear();
    stored.set('a', board('a'));
    stored.set('empty', board('empty', { items: [{ symbolId: null, done: false }] }));
    stored.set('lost', board('lost', { items: [{ symbolId: 'gone', done: false }] }));
    stored.set('token', board('token', { type: 'token', items: [], reward: undefined }));
    await visit(['a', 'empty', '<i>', 'lost', 'a', '', 'token']);
    expect(get).toHaveBeenCalledTimes(5);
    expect(sheets()).toHaveLength(2);
    expect(text()).toContain('Дошок, яких уже немає на цьому пристрої: 1.');
    expect(text()).toContain('Ще немає карток, тому пропущено: «Дошка empty», «Дошка lost».');
    expect(text()).not.toContain('<i>');
  });

  it('prints the boards without their ticks when asked', async () => {
    const box = () =>
      [...root().querySelectorAll('label')]
        .find((label) => label.textContent.includes('Позначки виконаного'))
        ?.querySelector('input');
    const unused = { items: [{ symbolId: 'water', done: false }] };
    // The strips never print ticks.
    await open(board('a', unused), board('b', {}, { printFormat: 'workbook' }));
    expect(box()).toBeUndefined();
    await open(board('a'), board('b'), board('c', unused));
    expect(box()!.checked).toBe(true);
    expect(root().querySelectorAll('.is-done')).toHaveLength(2);
    box()!.click();
    harness.detectChanges();
    expect(root().querySelectorAll('.is-done')).toHaveLength(0);
    expect(sheets()).toHaveLength(3);
    expect(box()!.checked).toBe(false);
    expect(stored.get('a')!.items[0].done).toBe(true);
  });

  it('uses the paper all boards share, else A4', async () => {
    const paper = () =>
      root().querySelector('app-several-boards-print-page')?.getAttribute('data-paper') ??
      root().dataset['paper'];
    await open(board('a', {}, { paperSize: 'a5' }), board('b', {}, { paperSize: 'a5' }));
    expect(paper()).toBe('a5');
    expect(text()).not.toContain('дошок для A5');
    await open(board('a', {}, { paperSize: 'a5' }), board('c', {}, { paperSize: 'a3' }));
    expect(paper()).toBe('a4');
    expect(text()).toContain('Дошки для A3 тут зменшено до A4: «Дошка c».');
    expect(sheets().map(({ dataset }) => dataset['paper'])).toEqual(['a5', 'a4']);
  });

  describe('whose the boards are', () => {
    const owners = () => sheets().map((s) => s.querySelector('.owner')?.textContent);
    const option = () =>
      [...root().querySelectorAll('label')].find((l) => l.textContent.includes('ім’я дитини'));
    const own = { childProfileId: 'kid', title: 'Ранок' };
    beforeEach(() => localStorage.clear());
    afterEach(() => localStorage.clear());

    it('the screen always says it; the paper only when asked, on this device', async () => {
      await open(board('a', own), board('b', { title: 'Ранок' }, { printFormat: 'whiteboard' }));
      const headings = [...root().querySelectorAll('h2.no-print')].map((h) =>
        h.textContent.replace(/\s+/g, ' ').trim(),
      );
      expect(headings).toEqual(['Ранок — Марійка', 'Ранок']);
      expect(owners()).toEqual([undefined, undefined]);
      option()!.querySelector('input')!.click();
      harness.detectChanges();
      expect(owners()).toEqual(['Марійка', undefined]);
      expect(localStorage.getItem('vs-ua-print-child-name')).toBe('on');
      await open(board('c', own));
      expect(owners()).toEqual(['Марійка']);
    });

    it('tells apart boards of one title that are left out', async () => {
      const none = { items: [{ symbolId: null, done: false }] };
      await open(board('a', own), board('b', { ...own, ...none }));
      expect(text()).toContain('тому пропущено: «Ранок» (Марійка).');
    });

    it('offers no name where no board has a child', async () => {
      await open(board('a'), board('b', { childProfileId: 'gone' }));
      expect(option()).toBeUndefined();
    });
  });

  it('lets go of every picture it took', async () => {
    await open(board('a'));
    await open(board('b'), board('c'));
    await harness.navigateByUrl('/about');
    expect(library.acquireObjectUrl).toHaveBeenCalledTimes(2);
    expect(library.releaseObjectUrl.mock.calls).toEqual([['water'], ['water']]);
  });

  it('says when the storage cannot be read, or nothing was asked for', async () => {
    get.mockRejectedValueOnce(new Error('closed'));
    await visit(['a']);
    expect(root().querySelector('[role=alert]')!.textContent).toContain('Не вдалося відкрити');
    await harness.navigateByUrl('/board/print');
    await harness.fixture.whenStable();
    harness.detectChanges();
    expect(text()).toContain('Немає що друкувати.');
  });
});
