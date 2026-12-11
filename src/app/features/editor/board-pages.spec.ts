import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { of } from 'rxjs';
import { routes } from '../../app.routes';
import type { Board, SymbolRecord } from '../../core/models';
import { BoardRepository } from '../../core/services/board-repository';
import { ChildProfileRepository } from '../../core/services/child-profile-repository';
import { SettingsService } from '../../core/services/settings.service';
import { SymbolLibraryService } from '../../core/services/symbol-library.service';
import { SymbolPicker } from '../symbols/symbol-picker';
import { BoardEditorPage } from './board-editor-page';

const water: SymbolRecord = {
  id: 'photo:water',
  labelUk: 'Вода',
  source: 'photo',
  sourceId: '',
  keywords: [],
  attribution: '',
  imageBlob: new Blob(['png']),
};

describe('Board routes', () => {
  let harness: RouterTestingHarness;
  let board: Board;
  const repo = {
    boards: of([]),
    get: vi.fn<BoardRepository['get']>(),
    create: vi.fn<BoardRepository['create']>(),
    save: vi.fn<BoardRepository['save']>(),
    duplicate: vi.fn<BoardRepository['duplicate']>(),
  };
  const library = {
    get: vi.fn<SymbolLibraryService['get']>(),
    all: async () => [water],
    acquireObjectUrl: vi.fn(() => 'blob:water'),
    releaseObjectUrl: vi.fn(),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    board = {
      id: 'a',
      type: 'firstThen',
      title: 'Ранок',
      createdAt: 1,
      updatedAt: 1,
      items: [
        { symbolId: water.id, done: true, label: 'Пити' },
        { symbolId: null, done: false },
      ],
      style: {
        symbolSize: 'M',
        labelPosition: 'below',
        letterCase: 'asTyped',
        fontFamily: 'Nunito',
        highContrast: false,
        boardColor: '#fff',
      },
    };
    repo.get.mockImplementation(async (id) => (id === board.id ? board : undefined));
    repo.create.mockResolvedValue(board);
    repo.save.mockImplementation(async (changed) => (board = changed));
    library.get.mockImplementation(async (id) => (id === water.id ? water : undefined));
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes),
        { provide: ChildProfileRepository, useValue: { profiles: of([]) } },
        { provide: BoardRepository, useValue: repo },
        { provide: SymbolLibraryService, useValue: library },
        {
          provide: SettingsService,
          useValue: { load: async () => ({ attributionText: 'Авторство символів' }) },
        },
      ],
    });
    harness = await RouterTestingHarness.create();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  function el<T extends HTMLElement = HTMLElement>(selector: string) {
    return harness.routeNativeElement!.querySelector<T>(selector)!;
  }

  function button(text: string) {
    return Array.from(harness.routeNativeElement!.querySelectorAll('button')).find((button) =>
      button.textContent?.includes(text),
    )!;
  }

  function type(selector: string, value: string) {
    const input = el<HTMLInputElement>(selector);
    input.value = value;
    input.dispatchEvent(new Event('input'));
    harness.detectChanges();
  }

  async function settle() {
    await harness.fixture.whenStable();
    harness.detectChanges();
  }

  async function edit() {
    const page = await harness.navigateByUrl('/board/a/edit', BoardEditorPage);
    await settle();
    return page;
  }

  it('loads a saved board, debounces from the latest change and shows save status', async () => {
    await edit();
    expect(el<HTMLInputElement>('.board-title').value).toBe('Ранок');
    expect(el('.card-label').textContent).toBe('Пити');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    type('.board-title', 'День');
    await vi.advanceTimersByTimeAsync(300);
    type('.board-title', 'Мій день');
    await vi.advanceTimersByTimeAsync(499);
    expect(repo.save).not.toHaveBeenCalled();
    expect(el('.status').textContent).toContain('Зберігаю');
    await vi.advanceTimersByTimeAsync(1);
    harness.detectChanges();
    expect(repo.save).toHaveBeenCalledTimes(1);
    expect(board.title).toBe('Мій день');
    expect(el('.status').textContent).toContain('Збережено');
  });

  it('accepts a pick, removing the old override and completion, and releases cached images', async () => {
    const page = await edit();
    el('button.symbol-card').click();
    harness.detectChanges();
    expect(el<HTMLDialogElement>('dialog.picker').open).toBe(true);
    const picker: SymbolPicker = harness.routeDebugElement!.query(
      By.directive(SymbolPicker),
    ).componentInstance;
    picker.picked.emit({ ...water, id: 'photo:milk', labelUk: 'Молоко' });
    picker.close();
    await settle();
    expect(page.session.board()!.items[0]).toEqual({
      symbolId: 'photo:milk',
      done: false,
      label: undefined,
    });
    expect(el('.card-label').textContent).toBe('Молоко');
    expect(library.releaseObjectUrl).toHaveBeenCalledWith(water.id);
    await harness.navigateByUrl('/');
    expect(library.releaseObjectUrl).toHaveBeenCalledWith('photo:milk');
    expect(board.items[0].symbolId).toBe('photo:milk');
  });

  it('shares one URL per id and keeps deleted symbols empty without rewriting the board', async () => {
    board.type = 'choice';
    board.items.push({ ...board.items[0] });
    board.items[1] = { symbolId: 'deleted', done: true, label: 'Старий підпис' };
    await edit();
    expect(library.acquireObjectUrl).toHaveBeenCalledTimes(1);
    expect(el('.symbol-card.is-empty')).toBeTruthy();
    expect(el('.card-list').textContent).toContain('символ видалено');
    type('.board-title', 'Вибір');
    await harness.navigateByUrl('/');
    expect(board.items[1].symbolId).toBe('deleted');
    expect(library.releaseObjectUrl).toHaveBeenCalledTimes(1);
  });

  it('edits and clears a local label, reorders steps, limits deletion and addition, and undoes changes', async () => {
    const page = await edit();
    const items = () => page.session.board()!.items;
    el('.card-action').click();
    harness.detectChanges();
    expect(button('Видалити картку').disabled).toBe(true);
    type('#card-label', 'Випити води');
    expect(el('.card-label').textContent).toBe('Випити води');
    button('Праворуч').click();
    harness.detectChanges();
    expect(button('Праворуч').disabled).toBe(true);
    expect(items()[1].label).toBe('Випити води');
    button('Очистити').click();
    harness.detectChanges();
    expect(items()[1].symbolId).toBeNull();
    el('.undo').click();
    harness.detectChanges();
    expect(items()[1].symbolId).toBe(water.id);
    button('Додати картку').click();
    harness.detectChanges();
    expect(items()).toHaveLength(3);
    expect(button('Додати картку')).toBeUndefined();
    el('.card-action').click();
    harness.detectChanges();
    button('Видалити картку').click();
    harness.detectChanges();
    expect(items()).toHaveLength(2);
    expect(items()[0].symbolId).toBe(water.id);
    document.dispatchEvent(new KeyboardEvent('keydown', { ctrlKey: true, key: 'z' }));
    expect(items()).toHaveLength(3);
  });

  it('picks the token reward separately and undoes earned tokens', async () => {
    board.type = 'token';
    board.items = Array.from({ length: 3 }, () => ({ symbolId: null, done: false }));
    board.reward = { symbolId: null, done: false };
    const page = await edit();
    el('.reward-zone button').click();
    const picker: SymbolPicker = harness.routeDebugElement!.query(
      By.directive(SymbolPicker),
    ).componentInstance;
    picker.picked.emit(water);
    picker.close();
    await settle();
    expect(page.session.board()!.reward?.symbolId).toBe(water.id);
    el('.token-slot').click();
    harness.detectChanges();
    expect(page.session.board()!.items[0].done).toBe(true);
    el('.undo').click();
    expect(page.session.board()!.items[0].done).toBe(false);
    expect(page.session.board()!.reward?.symbolId).toBe(water.id);
  });

  it('keeps the edit available for retry when a save fails before navigation', async () => {
    await edit();
    repo.save.mockRejectedValueOnce(new Error('storage unavailable'));
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    type('.board-title', 'Вечір');
    const router = TestBed.inject(Router);
    expect(await router.navigateByUrl('/board/a/show')).toBe(false);
    await settle();
    expect(el('.status').textContent).toContain('Не вдалося зберегти');
    button('Повторити').click();
    await settle();
    expect(board.title).toBe('Вечір');
    expect(el('.status').textContent).toContain('Збережено');
  });

  it('keeps the most recent twenty undo steps', async () => {
    await edit();
    for (let i = 1; i <= 21; i++) type('.board-title', String(i));
    for (let i = 0; i < 20; i++) {
      el('.undo').click();
      harness.detectChanges();
    }
    expect(el<HTMLInputElement>('.board-title').value).toBe('1');
    expect(el<HTMLButtonElement>('.undo').disabled).toBe(true);
  });

  it('flushes the last edit before duplicating and resets history for the new id', async () => {
    await edit();
    repo.duplicate.mockImplementation(
      async () => (board = { ...board, id: 'copy', title: board.title + ' (копія)' }),
    );
    type('.board-title', 'Нова');
    button('Дублювати').click();
    await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe('/board/copy/edit'));
    await settle();
    expect(el<HTMLInputElement>('.board-title').value).toBe('Нова (копія)');
    expect(el<HTMLButtonElement>('.undo').disabled).toBe(true);
  });

  it('persists taps and reset, then returns to the originating library', async () => {
    board.items[0].done = false;
    await harness.navigateByUrl('/');
    await harness.navigateByUrl('/board/a/show');
    await settle();
    el('button.symbol-card').click();
    await settle();
    expect(board.items[0].done).toBe(true);
    button('Скинути').click();
    await settle();
    expect(board.items.every((item) => !item.done)).toBe(true);
    expect(repo.save).toHaveBeenCalledTimes(2);
    el('.show-btn--exit').click();
    await settle();
    expect(TestBed.inject(Router).url).toBe('/');
  });

  it('prints settings attribution on both token sheets and applies the print toggles', async () => {
    board.type = 'token';
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    await harness.navigateByUrl('/board/a/print');
    await settle();
    const sheets = harness.routeNativeElement!.querySelectorAll('app-print-sheet');
    expect(sheets).toHaveLength(2);
    for (const sheet of sheets) expect(sheet.textContent).toContain('Авторство символів');
    expect(print).not.toHaveBeenCalled();
    harness
      .routeNativeElement!.querySelectorAll<HTMLInputElement>('input')
      .forEach((input) => input.click());
    harness.detectChanges();
    expect(el('.crop-mark')).toBeNull();
    expect(el('.hide-velcro')).toBeTruthy();
    button('Друкувати').click();
    await settle();
    expect(print).toHaveBeenCalledOnce();
  });

  it('auto-prints once after rendering when requested', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {
      expect(el('.print-attribution').textContent).toContain('Авторство символів');
    });
    await harness.navigateByUrl('/board/a/print?auto=1');
    await settle();
    await vi.waitFor(() => expect(print).toHaveBeenCalledOnce());
  });

  it('creates a valid template and replaces the creation URL', async () => {
    const router = TestBed.inject(Router);
    const navigate = vi.spyOn(router, 'navigate');
    await harness.navigateByUrl('/board/new/firstThen');
    await settle();
    expect(repo.create).toHaveBeenCalledWith('firstThen');
    expect(navigate).toHaveBeenCalledWith(['/board', 'a', 'edit'], { replaceUrl: true });
    expect(router.url).toBe('/board/a/edit');
  });

  it('declines an unsupported template without creating a board', async () => {
    await harness.navigateByUrl('/board/new/invalid');
    await settle();
    expect(repo.create).not.toHaveBeenCalled();
    expect(el('[role="alert"]').textContent).toContain('Невідомий тип дошки');
  });

  it('shows a way back for a missing board', async () => {
    await harness.navigateByUrl('/board/absent/edit');
    await settle();
    expect(el('[role="alert"]').textContent).toContain('Дошку не знайдено');
    expect(el('a').getAttribute('href')).toBe('/');
  });
});
