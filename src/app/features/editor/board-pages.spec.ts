import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { of } from 'rxjs';
import { routes } from '../../app.routes';
import type { Board, SymbolRecord } from '../../core/models';
import {
  BoardConflictError,
  BoardDeletedError,
  BoardRepository,
  clearBoardSymbols,
} from '../../core/services/board-repository';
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
    setDone: vi.fn<BoardRepository['setDone']>(),
    resetDone: vi.fn<BoardRepository['resetDone']>(),
    setChoice: vi.fn<BoardRepository['setChoice']>(),
    setShowMode: vi.fn<BoardRepository['setShowMode']>(),
    duplicateForEach: vi.fn<BoardRepository['duplicateForEach']>(),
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
    repo.save.mockImplementation(
      async (changed) => (board = { ...changed, updatedAt: board.updatedAt + 1 }),
    );
    repo.setDone.mockImplementation(
      async (_shown, index, done) =>
        (board = {
          ...board,
          updatedAt: board.updatedAt + 1,
          items: board.items.map((item, i) => (i === index ? { ...item, done } : item)),
        }),
    );
    repo.resetDone.mockImplementation(
      async () =>
        (board = {
          ...board,
          updatedAt: board.updatedAt + 1,
          items: board.items.map((item) => ({ ...item, done: false })),
        }),
    );
    repo.setChoice.mockImplementation(
      async (_shown, index) =>
        (board = {
          ...board,
          updatedAt: board.updatedAt + 1,
          items: board.items.map((item, i) => ({ ...item, done: index !== null && i === index })),
        }),
    );
    repo.setShowMode.mockImplementation(
      async (_shown, showMode) =>
        (board = {
          ...board,
          updatedAt: board.updatedAt + 1,
          style: { ...board.style, showMode },
        }),
    );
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

  it('says that an empty title is not saved, until the last one is back', async () => {
    await edit();
    const title = el<HTMLInputElement>('.board-title');
    expect(title.getAttribute('aria-describedby')).toBeNull();
    type('.board-title', ' ');
    harness.detectChanges();
    expect(title.getAttribute('aria-invalid')).toBe('true');
    const note = el('#' + title.getAttribute('aria-describedby'));
    expect(note.textContent).toContain('Порожню назву не збережено. Поки що лишається «Ранок».');
    title.dispatchEvent(new Event('blur'));
    harness.detectChanges();
    expect(title.value).toBe('Ранок');
    expect(title.getAttribute('aria-invalid')).toBeNull();
    expect(el('.title-note')).toBeNull();
    expect(repo.save).not.toHaveBeenCalled();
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
    button('Пізніше').click();
    harness.detectChanges();
    expect(button('Пізніше').disabled).toBe(true);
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
    vi.useFakeTimers({ toFake: ['Date'] });
    for (let i = 1; i <= 21; i++) {
      type('.board-title', String(i));
      vi.advanceTimersByTime(1100);
    }
    for (let i = 0; i < 20; i++) {
      el('.undo').click();
      harness.detectChanges();
    }
    expect(el<HTMLInputElement>('.board-title').value).toBe('1');
    expect(el('.undo').getAttribute('aria-disabled')).toBe('true');
  });

  it('flushes the last edit before duplicating and resets history for the new id', async () => {
    await edit();
    repo.duplicateForEach.mockImplementation(async () => [
      (board = { ...board, id: 'copy', title: board.title + ' (копія)' }),
    ]);
    type('.board-title', 'Нова');
    button('Дублювати').click();
    await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe('/board/copy/edit'));
    await settle();
    expect(el<HTMLInputElement>('.board-title').value).toBe('Нова (копія)');
    expect(el('.undo').getAttribute('aria-disabled')).toBe('true');
  });

  it('patches only done flags from Show, resets in one write via celebration, and exits on double activation', async () => {
    board.items[0].done = false;
    await harness.navigateByUrl('/');
    await harness.navigateByUrl('/board/a/show');
    await settle();
    const back = vi.spyOn(TestBed.inject(Location), 'back');
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate');
    expect(button('Скинути')).toBeUndefined();
    el('button.symbol-card').click();
    await settle();
    expect(repo.setDone).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }), 0, true);
    expect(board.items[0].done).toBe(true);
    button('Ще раз').click();
    await settle();
    expect(repo.resetDone).toHaveBeenCalledTimes(1);
    expect(repo.resetDone).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }));
    expect(board.items.every((item) => !item.done)).toBe(true);
    expect(repo.save).not.toHaveBeenCalled();
    // Single tap on exit does not leave; double activation exits.
    el('.show-btn--exit').click();
    await settle();
    expect(back).not.toHaveBeenCalled();
    el('.show-btn--exit').click();
    await settle();
    expect(back).toHaveBeenCalledOnce();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('keeps the view the adult picked when the board was renamed meanwhile', async () => {
    board.type = 'schedule';
    board.items = [
      { symbolId: water.id, done: false, label: 'Пити' },
      { symbolId: water.id, done: false, label: 'Їсти' },
    ];
    await harness.navigateByUrl('/board/a/show');
    await settle();
    // Another tab renames the board; the stored copy is newer than the one on screen.
    board = { ...board, title: 'Нова назва', updatedAt: board.updatedAt + 5 };
    el('app-schedule-view-switch .trigger').click();
    await settle();
    button('По одному кроку').click();
    await settle();
    expect(repo.save).not.toHaveBeenCalled();
    expect(board.style.showMode).toBe('step');
    expect(board.title).toBe('Нова назва');
    expect(el('.step-progress-label').textContent).toContain('Крок 1 з 2');
  });

  it('switches a schedule to «По одному кроку» in Show and saves the choice with the board', async () => {
    board.type = 'schedule';
    board.items = [
      { symbolId: water.id, done: false, label: 'Пити' },
      { symbolId: water.id, done: false, label: 'Їсти' },
    ];
    await harness.navigateByUrl('/board/a/show');
    await settle();
    expect(el('app-schedule-step-mode')).toBeNull();
    el('app-schedule-view-switch .trigger').click();
    await settle();
    button('По одному кроку').click();
    await settle();
    expect(repo.setShowMode).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }), 'step');
    expect(repo.save).not.toHaveBeenCalled();
    expect(board.style.showMode).toBe('step');
    expect(el('.step-progress-label').textContent).toContain('Крок 1 з 2');
    button('Готово, далі').click();
    await settle();
    expect(repo.setDone).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }), 0, true);
    expect(el('.step-progress-label').textContent).toContain('Крок 2 з 2');
  });

  it('writes choice selection in one transaction and allows guarded corner reset in Show', async () => {
    board.type = 'choice';
    board.items = [
      { symbolId: water.id, done: true, label: 'Вода' },
      { symbolId: water.id, done: false, label: 'Сік' },
    ];
    await harness.navigateByUrl('/board/a/show');
    await settle();
    const cards =
      harness.routeNativeElement!.querySelectorAll<HTMLButtonElement>('button.symbol-card');
    cards[1].click();
    await settle();
    expect(repo.setChoice).toHaveBeenCalledTimes(1);
    expect(repo.setChoice).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }), 1);
    expect(board.items.map((item) => item.done)).toEqual([false, true]);
    expect(repo.setDone).not.toHaveBeenCalled();

    const cornerReset = el<HTMLButtonElement>('.corner-btn--reset');
    expect(cornerReset).toBeTruthy();
    cornerReset.click();
    await settle();
    expect(repo.resetDone).not.toHaveBeenCalled();
    cornerReset.click();
    await settle();
    expect(repo.resetDone).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }));
    expect(board.items.every((item) => !item.done)).toBe(true);
  });

  /** Storing a tap and reading the board again take several turns of the event loop. */
  async function followed() {
    for (let turn = 0; turn < 5; turn++) {
      await new Promise((resolve) => setTimeout(resolve));
      await settle();
    }
  }

  /** As the teacher's save in another tab; the page hears of it when it is visible again. */
  async function editElsewhere(patch: Partial<Board>) {
    board = { ...board, ...patch, updatedAt: board.updatedAt + 1 };
    setVisibility('visible');
    await followed();
  }

  it('stores a choice made on a newer version, for the card the child tapped', async () => {
    board.type = 'choice';
    board.items = ['Пити', 'Їсти'].map((label) => ({ symbolId: water.id, label, done: false }));
    await harness.navigateByUrl('/board/a/show');
    await followed();
    board = { ...board, items: [...board.items].reverse(), updatedAt: board.updatedAt + 1 };
    repo.setChoice.mockRejectedValueOnce(new BoardConflictError());
    const newer = board;
    el('button.symbol-card').click();
    await followed();
    expect(repo.setChoice).toHaveBeenCalledTimes(2);
    expect(repo.setChoice).toHaveBeenLastCalledWith(newer, 1);
    expect(el('.save-error')).toBeNull();
    expect(el('.choice-confirmation').textContent).toContain('Пити');
  });

  it('leaves Show without a confirmation if a tap conflicts during exit, and stores the tap', async () => {
    await harness.navigateByUrl('/board/a/show');
    await followed();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    repo.setDone.mockRejectedValueOnce(new BoardConflictError());
    el('button.symbol-card').click();
    expect(await TestBed.inject(Router).navigateByUrl('/board/a/edit')).toBe(true);
    expect(confirm).not.toHaveBeenCalled();
    expect(repo.setDone).toHaveBeenCalledTimes(2);
    expect(board.items[0].done).toBe(false);
  });

  describe('a schedule edited in another tab while it is shown', () => {
    const step = (label: string, done = false) => ({ symbolId: water.id, label, done });
    const labels = () =>
      [...harness.routeNativeElement!.querySelectorAll('.card-label')].map((l) => l.textContent);
    const cards = () => [
      ...harness.routeNativeElement!.querySelectorAll<HTMLElement>('button.symbol-card'),
    ];

    beforeEach(async () => {
      board.type = 'schedule';
      board.items = [step('Один', true), step('Два'), step('Три')];
      await harness.navigateByUrl('/board/a/show');
      await followed();
    });

    it('ticks the tapped step at its new place, and shows the new version', async () => {
      const newer = [step('Новий'), ...board.items];
      board = { ...board, title: 'Інша назва', items: newer, updatedAt: board.updatedAt + 1 };
      repo.setDone.mockRejectedValueOnce(new BoardConflictError());
      cards()[1].click();
      await followed();
      expect(labels()).toEqual(['Новий', 'Один', 'Два', 'Три']);
      expect(board.items.map(({ done }) => done)).toEqual([false, true, true, false]);
      expect(cards().map((card) => card.getAttribute('aria-pressed'))).toEqual([
        'false',
        'true',
        'true',
        'false',
      ]);
    });

    it('ticks nothing when the tapped step is gone', async () => {
      board = { ...board, items: [board.items[0], board.items[2]], updatedAt: board.updatedAt + 1 };
      repo.setDone.mockRejectedValueOnce(new BoardConflictError());
      cards()[1].click();
      await followed();
      expect(repo.setDone).toHaveBeenCalledOnce();
      expect(labels()).toEqual(['Один', 'Три']);
      expect(board.items.map(({ done }) => done)).toEqual([true, false]);
      expect(el('.save-error')).toBeNull();
    });

    it('shows what a tap found changed besides the cards', async () => {
      board = { ...board, title: 'Вечір', updatedAt: board.updatedAt + 1 };
      cards()[1].click();
      await followed();
      expect(el('.schedule-title').textContent).toBe('Вечір');
      expect(board.items[1].done).toBe(true);
    });

    it('keeps the focus on the step, or on the first card when it is gone', async () => {
      const second = cards()[1];
      second.focus();
      await editElsewhere({ items: [step('Новий'), ...board.items] });
      expect(labels()[0]).toBe('Новий');
      expect(document.activeElement).toBe(second);
      expect(cards()[2]).toBe(second);
      await editElsewhere({ items: [step('Новий'), step('Три')] });
      expect(document.activeElement).toBe(cards()[0]);
    });

    it('keeps a tap made while the pictures of the new version load', async () => {
      let loaded: (picture: SymbolRecord) => void = () => undefined;
      const milk = { ...step('Новий'), symbolId: 'photo:milk' };
      const picture = { ...water, id: milk.symbolId };
      const loading = new Promise<SymbolRecord>((resolve) => (loaded = resolve));
      library.get.mockImplementation(async (id) => (id === picture.id ? loading : water));
      board = { ...board, items: [...board.items, milk], updatedAt: board.updatedAt + 1 };
      setVisibility('visible');
      await vi.waitFor(() => expect(library.get).toHaveBeenCalledWith('photo:milk'));
      expect(labels()).toHaveLength(3);
      // The tap is still being stored when the pictures arrive: its tick must not blink.
      let store: () => void = () => undefined;
      const storing = new Promise<void>((resolve) => (store = resolve));
      const setDone = repo.setDone.getMockImplementation()!;
      repo.setDone.mockImplementationOnce(async (...tap) => {
        await storing;
        return setDone(...tap);
      });
      cards()[1].click();
      loaded(picture);
      await new Promise((resolve) => setTimeout(resolve, 20));
      harness.detectChanges();
      expect(cards()[1].getAttribute('aria-pressed')).toBe('true');
      store();
      await followed();
      expect(labels()).toEqual(['Один', 'Два', 'Три', 'Новий']);
      expect(cards()[1].getAttribute('aria-pressed')).toBe('true');
    });

    it('ignores a tap that lands just after the cards were rearranged', async () => {
      const tap = (index: number) =>
        cards()[index].dispatchEvent(new MouseEvent('click', { detail: 1, bubbles: true }));
      await editElsewhere({ title: 'Лише назва' });
      tap(1);
      await followed();
      expect(repo.setDone).toHaveBeenCalledTimes(1);
      const start = performance.now() + 10_000;
      const now = vi.spyOn(performance, 'now').mockReturnValue(start);
      await editElsewhere({ items: [step('Новий'), ...board.items] });
      now.mockReturnValue(start + 300);
      tap(3);
      await followed();
      expect(repo.setDone).toHaveBeenCalledTimes(1);
      now.mockReturnValue(start + 1000);
      tap(3);
      await followed();
      expect(repo.setDone).toHaveBeenCalledTimes(2);
      now.mockRestore();
    });

    it('does not draw the board again after its own tap', async () => {
      const title = el('.schedule-title');
      const reads = repo.get.mock.calls.length;
      cards()[1].click();
      await followed();
      cards()[2].click();
      await followed();
      expect(repo.setDone).toHaveBeenCalledTimes(2);
      expect(repo.get.mock.calls.length - reads).toBeLessThanOrEqual(4);
      expect(el('.schedule-title')).toBe(title);
      expect(board.items.every(({ done }) => done)).toBe(true);
    });
  });

  it('refreshes Show when returning to a board edited in another tab', async () => {
    await harness.navigateByUrl('/board/a/show');
    await settle();
    board = {
      ...board,
      updatedAt: board.updatedAt + 1,
      items: [{ symbolId: water.id, label: 'Випити води', done: false }, board.items[1]],
    };
    setVisibility('visible');
    await settle();
    expect(el('.card-label').textContent).toBe('Випити води');
    expect(el('.save-error')).toBeNull();
    expect(repo.setDone).not.toHaveBeenCalled();
  });

  it('goes back through history from Print opened inside the app', async () => {
    await edit();
    await harness.navigateByUrl('/board/a/print');
    await settle();
    const back = vi.spyOn(TestBed.inject(Location), 'back');
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate');
    button('Назад').click();
    await settle();
    expect(back).toHaveBeenCalledOnce();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('replaces the URL with the editor when Show is opened directly', async () => {
    const back = vi.spyOn(TestBed.inject(Location), 'back');
    await harness.navigateByUrl('/board/a/show');
    await settle();
    el('.show-btn--exit').click();
    el('.show-btn--exit').click();
    await settle();
    expect(back).not.toHaveBeenCalled();
    expect(TestBed.inject(Router).url).toBe('/board/a/edit');
  });

  it('keeps Show in fullscreen with an inline retry when a tap fails to save', async () => {
    await harness.navigateByUrl('/board/a/show');
    await settle();
    repo.setDone.mockRejectedValueOnce(new Error('storage unavailable'));
    el('button.symbol-card').click();
    await settle();
    expect(el('dialog.show-dialog')).toBeTruthy();
    expect(el('dialog.show-dialog .save-error').textContent).toContain('Не вдалося зберегти');
    expect(el('.show-btn--exit')).toBeTruthy();
    const unload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(true);
    button('Повторити').click();
    await settle();
    expect(repo.setDone).toHaveBeenCalledTimes(2);
    expect(board.items[0].done).toBe(false);
    expect(el('.save-error')).toBeNull();
    expect(el('dialog.show-dialog')).toBeTruthy();
  });

  it('prints settings attribution on both token sheets and applies the print toggles', async () => {
    board.type = 'token';
    // Too big for one sheet.
    Object.assign(board.style, { tokenCount: 10, symbolSize: 'XL' });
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

  function selectPrintOption(index: number, value: string) {
    const select = harness.routeNativeElement!.querySelectorAll('select')[index];
    select.value = value;
    select.dispatchEvent(new Event('change'));
    harness.detectChanges();
  }

  it('switches between formats and saves the paper settings, cleaning the missing picture like the repository does', async () => {
    board.items[1] = { symbolId: 'missing', label: 'Вправа', done: false };
    // The real repository clears a missing picture on every save (see board-repository.spec.ts).
    repo.save.mockImplementation(
      async (changed) =>
        (board = {
          ...clearBoardSymbols(changed, new Set(['missing']), 0),
          updatedAt: board.updatedAt + 1,
        }),
    );
    await harness.navigateByUrl('/board/a/print');
    await settle();
    const root = harness.routeNativeElement!;
    expect(el('app-print-sheet').dataset['format']).toBe('a4');
    expect(repo.save).not.toHaveBeenCalled();
    selectPrintOption(0, 'workbook');
    expect(root.querySelectorAll('.workbook-strip.cut-outline')).toHaveLength(3);
    selectPrintOption(1, '2');
    expect(root.querySelectorAll('.workbook-strip')).toHaveLength(2);
    await settle();
    expect(board.style).toMatchObject({ printFormat: 'workbook', printCopies: 2 });
    expect(board.items[1]).toEqual({ symbolId: null, label: 'Вправа', done: false });
    selectPrintOption(0, 'whiteboard');
    expect(el('.sheet--landscape')).toBeTruthy();
    el<HTMLInputElement>('.print-options input').click();
    harness.detectChanges();
    await settle();
    expect(board.style.printCardMode).toBe('cards1');
    // Only one printable card here, so the «Карток на аркуші» choice is hidden.
    expect(root.querySelectorAll('.print-options select')).toHaveLength(1);
    expect(root.querySelectorAll('app-symbol-card')).toHaveLength(1);
    selectPrintOption(0, 'a4');
    expect(el('.first-then-board')).toBeTruthy();
    expect(el('.sheet--landscape')).toBeNull();
    expect(el('app-print-format-sheet')).toBeNull();
  });

  it('numbers landscape schedule pages and marks only non-final sheets for continuation', async () => {
    board.type = 'schedule';
    board.style.printFormat = 'whiteboard';
    board.items = Array.from({ length: 10 }, () => ({ symbolId: water.id, done: false }));
    await harness.navigateByUrl('/board/a/print');
    await settle();
    const sheets = harness.routeNativeElement!.querySelectorAll('.sheet--landscape');
    expect(sheets).toHaveLength(2);
    for (const sheet of sheets) {
      expect(sheet.textContent).toContain('Авторство символів');
      expect(sheet.querySelectorAll('.crop-mark')).toHaveLength(4);
    }
    expect(sheets[0].textContent).toContain('продовження →');
    expect(sheets[1].textContent).not.toContain('продовження →');
    expect(sheets[1].querySelector('.step-number')?.textContent).toBe('6');
  });

  it('a format sheet numbers neither empty places nor cancelled steps', async () => {
    board.type = 'schedule';
    board.style.printFormat = 'whiteboard';
    const step = { symbolId: water.id, done: false };
    board.items = [step, { symbolId: null, done: false }, { ...step, cancelled: true }, step];
    await harness.navigateByUrl('/board/a/print');
    await settle();
    const cells = [...harness.routeNativeElement!.querySelectorAll('.cell')];
    expect(cells.map((cell) => cell.querySelector('.step-number')?.textContent)).toEqual([
      '1',
      undefined,
      '–',
      '2',
    ]);
  });

  it('offers the observation sheet of a schedule without changing the stored board', async () => {
    board.type = 'schedule';
    board.style.printFormat = 'whiteboard';
    await harness.navigateByUrl('/board/a/print');
    await settle();
    selectPrintOption(0, 'observation');
    const root = harness.routeNativeElement!;
    expect(el('app-board-print-pages')).toBeNull();
    expect(el('.sheet--landscape')).toBeNull();
    expect(root.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(root.querySelectorAll('tbody td')).toHaveLength(5);
    expect(el('app-print-hint').textContent).toContain('книжкову орієнтацію');
    selectPrintOption(1, '10');
    expect(root.querySelectorAll('tbody td')).toHaveLength(10);
    selectPrintOption(0, 'board');
    expect(el('.sheet--landscape')).toBeTruthy();
    await settle();
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('offers «Мій день» of a schedule without changing the stored board', async () => {
    board.type = 'schedule';
    board.style.printFormat = 'whiteboard';
    await harness.navigateByUrl('/board/a/print');
    await settle();
    expect(el('option[value=myDay]').textContent!.trim()).toBe('«Мій день» — розповісти батькам');
    selectPrintOption(0, 'myDay');
    expect(el('app-board-print-pages, app-observation-sheet')).toBeNull();
    expect(el('app-my-day-sheet h2').textContent).toBe('Мій день');
    expect(el('app-my-day-sheet .box')).toBeTruthy();
    expect(el('app-print-hint').textContent).toContain('книжкову орієнтацію');
    selectPrintOption(0, 'board');
    expect(el('.sheet--landscape')).toBeTruthy();
    await settle();
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('prints the board as new without its ticks, and stores nothing', async () => {
    board.type = 'schedule';
    const box = () =>
      [...harness.routeNativeElement!.querySelectorAll('label')]
        .find((label) => label.textContent.includes('Позначки виконаного'))
        ?.querySelector('input');
    await harness.navigateByUrl('/board/a/print');
    await settle();
    expect(box()!.checked).toBe(true);
    expect(el('.is-done .done-overlay')).toBeTruthy();
    box()!.click();
    harness.detectChanges();
    expect(el('.is-done, .done-overlay')).toBeNull();
    expect(el('.card-image')).toBeTruthy();
    selectPrintOption(0, 'observation');
    expect(box()).toBeUndefined();
    selectPrintOption(0, 'board');
    expect(box()!.checked).toBe(false);
    await settle();
    expect(repo.save).not.toHaveBeenCalled();
    expect(board.items[0].done).toBe(true);
  });

  it('says beside the observation sheet too that a print setting was not stored', async () => {
    board.type = 'schedule';
    await harness.navigateByUrl('/board/a/print');
    await settle();
    repo.save.mockRejectedValueOnce(new Error('disk'));
    selectPrintOption(1, 'workbook');
    await vi.waitFor(() => {
      harness.detectChanges();
      expect(el('[role=alert]')).toBeTruthy();
    }, 3000);
    selectPrintOption(0, 'observation');
    expect(el('app-observation-sheet')).toBeTruthy();
    expect(el('[role=alert]').textContent).toContain('Не вдалося зберегти формат друку.');
    button('Повторити').click();
    await settle();
    expect(el('[role=alert]')).toBeNull();
    expect(board.style.printFormat).toBe('workbook');
  });

  it('auto-prints once after rendering when requested', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {
      expect(el('.print-attribution').textContent).toContain('Авторство символів');
    });
    await harness.navigateByUrl('/board/a/print?auto=1');
    await settle();
    await vi.waitFor(() => expect(print).toHaveBeenCalledOnce());
    selectPrintOption(0, 'workbook');
    await settle();
    expect(print).toHaveBeenCalledOnce();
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

  function setVisibility(state: DocumentVisibilityState) {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
    document.dispatchEvent(new Event('visibilitychange'));
  }

  function toolButton(text: string) {
    return Array.from(el('dialog.item-tools').querySelectorAll('button')).find((button) =>
      button.textContent?.includes(text),
    )!;
  }

  describe('concurrent edits', () => {
    it('stops autosaving and offers a way home when the board was deleted elsewhere', async () => {
      await edit();
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      repo.save.mockRejectedValue(new BoardDeletedError('gone'));
      type('.board-title', 'Нова');
      await vi.advanceTimersByTimeAsync(500);
      harness.detectChanges();
      expect(el('[role="alert"]').textContent).toContain('Цю дошку видалено');
      expect(el('a').getAttribute('href')).toBe('/');
      expect(el('.board-title')).toBeNull();
      await vi.advanceTimersByTimeAsync(5000);
      expect(repo.save).toHaveBeenCalledTimes(1);
      const unload = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(unload);
      expect(unload.defaultPrevented).toBe(false);
    });

    it('reloads silently on return when another tab saved and nothing is pending', async () => {
      await edit();
      board = { ...board, title: 'З іншої вкладки', updatedAt: 50 };
      setVisibility('visible');
      await vi.waitFor(() => {
        harness.detectChanges();
        expect(el<HTMLInputElement>('.board-title').value).toBe('З іншої вкладки');
      });
      expect(el('.conflict')).toBeNull();
      expect(repo.save).not.toHaveBeenCalled();
    });

    describe('while the pictures of another tab’s version load', () => {
      let page: BoardEditorPage;
      let arrive!: () => void;
      let check: Promise<void>;

      beforeEach(async () => {
        page = await edit();
        const fork: SymbolRecord = { ...water, id: 'photo:fork', labelUk: 'Виделка' };
        const loading = new Promise<SymbolRecord>((resolve) => (arrive = () => resolve(fork)));
        library.get.mockImplementation((id) =>
          id === fork.id ? loading : Promise.resolve(id === water.id ? water : undefined),
        );
        repo.save.mockImplementation(async (changed, expected) => {
          if (expected !== board.updatedAt) throw new BoardConflictError();
          return (board = { ...changed, updatedAt: board.updatedAt + 1 });
        });
        board = {
          ...board,
          title: 'З іншої вкладки',
          updatedAt: 50,
          items: [{ symbolId: fork.id, done: false }, board.items[1]],
        };
        check = page.session.checkForChanges();
        await vi.waitFor(() => expect(library.get).toHaveBeenCalledWith(fork.id));
      });

      const expectConflict = () => {
        harness.detectChanges();
        expect(page.session.status()).toBe('conflict');
        expect(el('.conflict')).not.toBeNull();
        expect(board.title).toBe('З іншої вкладки');
        expect(board.items[0].symbolId).toBe('photo:fork');
        expect(page.session.board()!.items[0].symbolId).toBe(water.id);
        expect(page.session.images()).toHaveProperty([water.id]);
      };

      it('typed text conflicts instead of replacing that version', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        type('.board-title', 'Моя назва');
        arrive();
        await check;
        await vi.advanceTimersByTimeAsync(2000);
        expectConflict();
        expect(page.session.board()!.title).toBe('Моя назва');
      });

      it('text saved before the pictures arrive conflicts too', async () => {
        page.session.change({ ...page.session.board()!, title: 'Моя назва' });
        await page.session.flush();
        arrive();
        await check;
        expectConflict();
      });

      it('a recording started meanwhile stays with its card', async () => {
        const drafts = page.session.recordingDrafts();
        const { recordingBusy } = page.session;
        page.session.recordingBusy = () => true;
        arrive();
        await check;
        expectConflict();
        // The clip under way must land in the drafts the next save looks in.
        expect(page.session.recordingDrafts()).toBe(drafts);

        page.session.recordingBusy = recordingBusy;
        await page.session.reload();
        harness.detectChanges();
        expect(el('.conflict')).toBeNull();
        expect(page.session.board()!.items[0].symbolId).toBe('photo:fork');
      });

      it('two quick reloads out of a conflict load that version once', async () => {
        page.session.change({ ...page.session.board()!, title: 'Моя назва' });
        await page.session.flush();
        library.acquireObjectUrl.mockClear();
        library.releaseObjectUrl.mockClear();
        const reloads = [page.session.reload(), page.session.reload()];
        // Until it is here, the teacher's own version stays, and stays unsaved.
        expect(page.session.status()).toBe('conflict');
        arrive();
        await Promise.all([check, ...reloads]);
        expect(page.session.status()).toBe('saved');
        expect(page.session.board()!.title).toBe('З іншої вкладки');
        expect(library.acquireObjectUrl).toHaveBeenCalledOnce();
        expect(await page.session.canLeave()).toBe(true);
        expect(board.title).toBe('З іншої вкладки');
      });

      it('a reload that fails keeps the conflict and the teacher’s own version', async () => {
        page.session.change({ ...page.session.board()!, title: 'Моя назва' });
        await page.session.flush();
        library.get.mockRejectedValue(new Error('disk'));
        await page.session.reload();
        expect(page.session.status()).toBe('conflict');
        expect(page.session.board()!.title).toBe('Моя назва');
        expect(page.session.error()).not.toBe('');
      });

      it('says so when the other tab deletes the board before a reload', async () => {
        page.session.change({ ...page.session.board()!, title: 'Моя назва' });
        await page.session.flush();
        repo.get.mockResolvedValue(undefined);
        await page.session.reload();
        arrive();
        await check;
        expect(page.session.board()).toBeUndefined();
        expect(page.session.error()).toBe('Цю дошку видалено');
        expect(page.session.status()).toBe('saved');
      });

      it('takes the other version when nothing was touched', async () => {
        arrive();
        await check;
        harness.detectChanges();
        expect(page.session.status()).toBe('saved');
        expect(el<HTMLInputElement>('.board-title').value).toBe('З іншої вкладки');
      });
    });

    it('does not reload when the stored board is the one this tab saved', async () => {
      const page = await edit();
      const loaded = page.session.board();
      setVisibility('visible');
      await settle();
      expect(page.session.board()).toBe(loaded);
    });

    it('warns instead of overwriting when another tab saved and edits are pending', async () => {
      const page = await edit();
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      type('.board-title', 'Моя назва');
      board = { ...board, title: 'Чужа назва', updatedAt: 50 };
      setVisibility('visible');
      await vi.advanceTimersByTimeAsync(10);
      harness.detectChanges();
      expect(el('.conflict').textContent).toContain('Дошку змінено в іншій вкладці');
      await vi.advanceTimersByTimeAsync(2000);
      expect(repo.save).not.toHaveBeenCalled();
      expect(page.session.board()!.title).toBe('Моя назва');
      button('Завантажити нову версію').click();
      await vi.advanceTimersByTimeAsync(10);
      harness.detectChanges();
      expect(el<HTMLInputElement>('.board-title').value).toBe('Чужа назва');
      expect(el('.conflict')).toBeNull();
    });

    describe('when the repository drops a picture deleted in another tab', () => {
      /** What the real repository returns: the dead picture cleared, label kept. */
      const withoutPicture = (changed: Board): Board => ({
        ...changed,
        items: changed.items.map((item) =>
          item.symbolId === water.id ? { ...item, symbolId: null, done: false } : item,
        ),
        updatedAt: board.updatedAt + 1,
      });

      it('adopts the saved content and tells the teacher', async () => {
        const page = await edit();
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        repo.save.mockImplementation(async (changed) => (board = withoutPicture(changed)));
        type('.board-title', 'Нова назва');
        await vi.advanceTimersByTimeAsync(500);
        harness.detectChanges();
        expect(page.session.board()!.items[0]).toEqual({
          symbolId: null,
          done: false,
          label: 'Пити',
        });
        expect(page.session.board()!.title).toBe('Нова назва');
        expect(el('.card-label')).toBeNull(); // the dead picture is no longer shown
        expect(el('.status').textContent).toContain('Збережено');
        expect(el('.sync-note').getAttribute('role')).toBe('status');
        expect(el('.sync-note').textContent).toContain('видалено');
      });

      it('adopts a dropped reward, token shape and child too', async () => {
        board = {
          ...board,
          type: 'token',
          childProfileId: 'kid',
          reward: { symbolId: water.id, done: false },
          style: { ...board.style, tokenShape: water.id },
        };
        const page = await edit();
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        repo.save.mockImplementation(async (changed) => {
          const saved: Board = {
            ...changed,
            reward: { symbolId: null, done: false },
            style: { ...changed.style, tokenShape: 'star' },
            updatedAt: board.updatedAt + 1,
          };
          delete saved.childProfileId;
          return (board = saved);
        });
        type('.board-title', 'Нова назва');
        await vi.advanceTimersByTimeAsync(500);
        harness.detectChanges();
        const shown = page.session.board()!;
        expect(shown.reward).toEqual({ symbolId: null, done: false });
        expect(shown.style.tokenShape).toBe('star');
        expect(shown.childProfileId).toBeUndefined();
        expect(el('.sync-note').textContent).toContain('Деякі символи видалено');
        expect(el('.sync-note').textContent).toContain('Профіль дитини видалено');
      });

      it('keeps undo available after cleanup and clears the announcement on reload', async () => {
        const originalTitle = board.title;
        const page = await edit();
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        repo.save.mockImplementation(async (changed) => (board = withoutPicture(changed)));
        type('.board-title', 'Нова назва');
        await vi.advanceTimersByTimeAsync(500);
        harness.detectChanges();
        expect(el('.sync-note').textContent).toContain('символи видалено');

        el('.undo').click();
        harness.detectChanges();
        expect(el('.sync-note').textContent).toBe('');
        await vi.advanceTimersByTimeAsync(500);
        harness.detectChanges();
        expect(board.title).toBe(originalTitle);
        expect(board.items[0].symbolId).toBeNull();
        expect(el('.sync-note').textContent).toContain('символи видалено');

        await page.session.reload();
        harness.detectChanges();
        expect(el('.sync-note').textContent).toBe('');
      });

      it('leaves the board and the note alone when nothing was dropped', async () => {
        const page = await edit();
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        type('.board-title', 'Нова назва');
        const typed = page.session.board();
        await vi.advanceTimersByTimeAsync(500);
        expect(page.session.board()).toBe(typed);
        expect(el('.sync-note').textContent).toBe('');
      });

      it('does not touch what is being typed, or the focus, while newer edits are queued', async () => {
        const page = await edit();
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        let finish!: () => void;
        const gate = new Promise<void>((resolve) => (finish = resolve));
        repo.save.mockImplementationOnce(async (changed) => {
          await gate;
          return (board = withoutPicture(changed));
        });
        type('.board-title', 'Р');
        await vi.advanceTimersByTimeAsync(500); // the first save is in flight
        const title = el<HTMLInputElement>('.board-title');
        title.focus();
        type('.board-title', 'Ра'); // typing continues meanwhile
        const typing = page.session.board();
        finish();
        await vi.advanceTimersByTimeAsync(0);
        harness.detectChanges();
        // The first save is stale: its content is not adopted over the newer text.
        expect(page.session.board()).toBe(typing);
        expect(el<HTMLInputElement>('.board-title').value).toBe('Ра');
        expect(document.activeElement).toBe(title);
        // The newer save then arrives and its content is adopted, still without losing focus.
        repo.save.mockImplementation(async (changed) => (board = withoutPicture(changed)));
        await vi.advanceTimersByTimeAsync(500);
        harness.detectChanges();
        expect(page.session.board()!.items[0].symbolId).toBeNull();
        expect(page.session.board()!.title).toBe('Ра');
        expect(el<HTMLInputElement>('.board-title')).toBe(title);
        expect(document.activeElement).toBe(title);
      });
    });

    it('flushes pending edits when the page is hidden', async () => {
      await edit();
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      type('.board-title', 'Швидко');
      expect(repo.save).not.toHaveBeenCalled();
      setVisibility('hidden');
      await vi.advanceTimersByTimeAsync(0);
      expect(repo.save).toHaveBeenCalledOnce();
      expect(board.title).toBe('Швидко');
    });

    it('guards closing the tab from the first keystroke until the edit is stored', async () => {
      await edit();
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      const guarded = () => {
        const unload = new Event('beforeunload', { cancelable: true });
        window.dispatchEvent(unload);
        return unload.defaultPrevented;
      };
      expect(guarded()).toBe(false);
      let finish!: () => void;
      repo.save.mockImplementationOnce(async (changed) => {
        await new Promise<void>((resolve) => (finish = resolve));
        return (board = { ...changed, updatedAt: board.updatedAt + 1 });
      });
      type('.board-title', 'Щойно введено');
      expect(guarded()).toBe(true); // waiting for a pause in typing
      await vi.advanceTimersByTimeAsync(500);
      expect(repo.save).toHaveBeenCalledOnce();
      expect(guarded()).toBe(true); // being written
      finish();
      await vi.advanceTimersByTimeAsync(0);
      expect(guarded()).toBe(false);

      repo.save.mockRejectedValueOnce(new Error('storage unavailable'));
      type('.board-title', 'Не збережеться');
      await vi.advanceTimersByTimeAsync(500);
      harness.detectChanges();
      expect(el('.status').textContent).toContain('Не вдалося зберегти');
      expect(guarded()).toBe(true);
    });

    it('does not ask a child about a tap that is still being stored', async () => {
      await harness.navigateByUrl('/board/a/show');
      await settle();
      repo.setDone.mockReturnValueOnce(new Promise(() => undefined));
      el('button.symbol-card').click();
      await settle();
      expect(repo.setDone).toHaveBeenCalledOnce();
      const unload = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(unload);
      expect(unload.defaultPrevented).toBe(false);
    });
  });

  describe('undo', () => {
    it('merges quick typing in a field into one step and splits it after a pause', async () => {
      await edit();
      vi.useFakeTimers({ toFake: ['Date'] });
      for (const value of ['Р', 'Ра', 'Ран']) {
        type('.board-title', value);
        vi.advanceTimersByTime(300);
      }
      vi.advanceTimersByTime(1000);
      type('.board-title', 'Ранк');
      el('.undo').click();
      harness.detectChanges();
      expect(el<HTMLInputElement>('.board-title').value).toBe('Ран');
      el('.undo').click();
      harness.detectChanges();
      expect(el<HTMLInputElement>('.board-title').value).toBe('Ранок');
      expect(el('.undo').getAttribute('aria-disabled')).toBe('true');
    });

    it('merges quick label edits and never merges different fields', async () => {
      const page = await edit();
      vi.useFakeTimers({ toFake: ['Date'] });
      el('.card-action').click();
      harness.detectChanges();
      type('#card-label', 'Н');
      vi.advanceTimersByTime(200);
      type('#card-label', 'Но');
      vi.advanceTimersByTime(200);
      type('.board-title', 'Т');
      el('.undo').click();
      harness.detectChanges();
      expect(page.session.board()!.title).toBe('Ранок');
      expect(page.session.board()!.items[0].label).toBe('Но');
      el('.undo').click();
      harness.detectChanges();
      expect(page.session.board()!.items[0].label).toBe('Пити');
    });

    it('leaves Ctrl+Z to the browser inside text fields and undoes the board elsewhere', async () => {
      const page = await edit();
      type('.board-title', 'Нова');
      const keydown = () =>
        new KeyboardEvent('keydown', {
          ctrlKey: true,
          key: 'z',
          bubbles: true,
          cancelable: true,
        });
      const inField = keydown();
      el('.board-title').dispatchEvent(inField);
      expect(inField.defaultPrevented).toBe(false);
      expect(page.session.board()!.title).toBe('Нова');
      const elsewhere = keydown();
      document.body.dispatchEvent(elsewhere);
      expect(elsewhere.defaultPrevented).toBe(true);
      expect(page.session.board()!.title).toBe('Ранок');
    });
  });

  describe('card tools', () => {
    it('describes cards for assistive technology', async () => {
      await edit();
      expect(el('.card-action').getAttribute('aria-label')).toBeNull();
      expect(el('.card-action').textContent!.replace(/\s+/g, ' ').trim()).toBe(
        'Картка 1, Пити. Редагувати',
      );
    });

    it('names move buttons by orientation', async () => {
      board.type = 'schedule';
      board.style.orientation = 'vertical';
      board.items = Array.from({ length: 4 }, () => ({ symbolId: null, done: false }));
      await edit();
      el('.card-more').click();
      harness.detectChanges();
      expect(toolButton('Раніше').textContent).toContain('↑ Раніше');
      expect(toolButton('Пізніше').textContent).toContain('Пізніше ↓');
      expect(toolButton('Раніше').textContent).not.toContain('←');
    });

    it('moves focus to the other direction and announces the new position', async () => {
      await edit();
      el('.card-action').click();
      harness.detectChanges();
      toolButton('Пізніше').click();
      await settle();
      expect(toolButton('Пізніше').disabled).toBe(true);
      expect(document.activeElement).toBe(toolButton('Раніше'));
      expect(el('dialog.item-tools [role="status"]').textContent).toBe(
        'Картку переміщено на позицію 2 з 2',
      );
    });

    it('focuses the previous card after deleting, or the add button for the first one', async () => {
      board.type = 'schedule';
      board.items = Array.from({ length: 5 }, () => ({ symbolId: null, done: false }));
      await edit();
      const cards = () => Array.from(el('.card-list').querySelectorAll('.card-action'));
      const more = () => el('.card-list').querySelectorAll<HTMLButtonElement>('.card-more');
      more()[2].click();
      harness.detectChanges();
      toolButton('Видалити картку').click();
      await settle();
      expect(cards()).toHaveLength(4);
      expect(document.activeElement).toBe(cards()[1]);
      expect(el('.cards-bar + [role="status"]').textContent).toBe('Картку видалено');
      more()[0].click();
      harness.detectChanges();
      toolButton('Видалити картку').click();
      await settle();
      expect(document.activeElement).toBe(button('Додати картку'));
    });

    it('offers to choose a reward when a token board has none', async () => {
      board.type = 'token';
      board.items = Array.from({ length: 3 }, () => ({ symbolId: null, done: false }));
      delete board.reward;
      const page = await edit();
      el('.card-action').click();
      harness.detectChanges();
      expect(el('.card-action').textContent).toContain('Обрати нагороду');
      expect(el('.card-more')).toBeNull();
      expect(el<HTMLDialogElement>('dialog.picker').open).toBe(true);
      const picker: SymbolPicker = harness.routeDebugElement!.query(
        By.directive(SymbolPicker),
      ).componentInstance;
      picker.picked.emit(water);
      picker.close();
      await settle();
      expect(page.session.board()!.reward).toMatchObject({ symbolId: water.id, done: false });
    });
  });
});
