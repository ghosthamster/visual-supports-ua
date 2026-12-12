import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { BehaviorSubject, of } from 'rxjs';
import type { Board, SymbolRecord } from '../../core/models';
import { BoardRepository } from '../../core/services/board-repository';
import { ChildProfileRepository } from '../../core/services/child-profile-repository';
import { SymbolLibraryService } from '../../core/services/symbol-library.service';
import { Library } from './library';
import { button, enter, setupDialogs } from './test-controls';

describe('Library', () => {
  let fixture: ComponentFixture<Library>;
  let root: HTMLElement;
  const boards = new BehaviorSubject<Board[]>([]);
  const repo = { boards, create: vi.fn(), rename: vi.fn(), duplicate: vi.fn(), delete: vi.fn() };
  const symbols = { get: vi.fn(), acquireObjectUrl: vi.fn(), releaseObjectUrl: vi.fn() };
  const board: Board = {
    id: 'one',
    title: 'Мій ранок',
    type: 'schedule',
    childProfileId: 'p',
    updatedAt: Date.now() - 120000,
    createdAt: 0,
    style: {
      letterCase: 'upper',
      labelPosition: 'below',
      symbolSize: 'L',
      fontFamily: 'Nunito',
      boardColor: '#ffffff',
      highContrast: false,
    },
    items: [null, 'a', 'b', 'c', 'd', 'e'].map((symbolId) => ({ symbolId, done: false })),
  };

  beforeEach(async () => {
    vi.resetAllMocks();
    boards.next([board]);
    repo.create.mockResolvedValue(board);
    symbols.get.mockImplementation(async (id: string) => ({ id, imageBlob: new Blob() }));
    symbols.acquireObjectUrl.mockImplementation(({ id }: SymbolRecord) => 'blob:' + id);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: BoardRepository, useValue: repo },
        {
          provide: ChildProfileRepository,
          useValue: { profiles: of([{ id: 'p', displayName: 'Лев' }]) },
        },
        { provide: SymbolLibraryService, useValue: symbols },
      ],
    });
    fixture = TestBed.createComponent(Library);
    root = fixture.nativeElement;
    await fixture.whenStable();
    setupDialogs(root);
  });

  it('creates all four templates and navigates to the editor', async () => {
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const tiles = root.querySelectorAll<HTMLButtonElement>('.tile');
    expect(tiles).toHaveLength(4);
    for (const tile of tiles) {
      tile.click();
      await fixture.whenStable();
    }
    expect(repo.create.mock.calls).toEqual([['firstThen'], ['schedule'], ['token'], ['choice']]);
    expect(navigate).toHaveBeenCalledTimes(4);
    expect(navigate).toHaveBeenCalledWith(['/board', 'one', 'edit']);
    enter(root, 'select', 'p');
    tiles[0].click();
    await fixture.whenStable();
    expect(repo.create).toHaveBeenLastCalledWith('firstThen', { childProfileId: 'p' });
  });

  it('links to the timer from the page header', () => {
    const link = root.querySelector<HTMLAnchorElement>('.row a.timer-link')!;
    expect(link.textContent!.trim()).toBe('Таймер');
    expect(link.getAttribute('href')).toBe('/timer');
  });

  it('shows profile, date and action links, combining title search with the selected profile', async () => {
    expect(root.querySelector('article')?.textContent).toContain('Лев');
    expect(root.textContent).toContain('змінено 2 хвилини тому');
    expect(Array.from(root.querySelectorAll('article a'), (a) => a.getAttribute('href'))).toEqual([
      '/board/one/edit',
      '/board/one/show',
      '/board/one/print',
    ]);
    boards.next([board, { ...board, title: 'Після обіду', id: 'two', childProfileId: undefined }]);
    enter(root, 'select', 'p');
    enter(root, 'input[type=search]', '  РАНОК ');
    await fixture.whenStable();
    expect(root.querySelectorAll('article')).toHaveLength(1);
    enter(root, 'input[type=search]', 'обіду');
    await fixture.whenStable();
    expect(root.textContent).toContain('Дошок не знайдено');
    button(root, 'Скинути фільтри').click();
    await fixture.whenStable();
    expect(root.querySelectorAll('article')).toHaveLength(2);
    boards.next([]);
    await fixture.whenStable();
    expect(root.textContent).toContain('Тут будуть ваші дошки');
  });

  it('acquires at most four pictures and releases each one on teardown', () => {
    expect(Array.from(root.querySelectorAll('img'), (image) => image.src)).toEqual([
      'blob:a',
      'blob:b',
      'blob:c',
      'blob:d',
    ]);
    expect(symbols.get).toHaveBeenCalledTimes(4);
    fixture.destroy();
    expect(symbols.releaseObjectUrl.mock.calls.flat().sort()).toEqual(['a', 'b', 'c', 'd']);
  });

  it('ignores a late preview after the board disappears', async () => {
    let resolve!: (symbol: { id: string }) => void;
    const delayed = new Promise((r) => {
      resolve = r;
    });
    symbols.get.mockReturnValueOnce(delayed);
    boards.next([{ ...board, items: [], reward: { symbolId: 'reward', done: false } }]);
    await fixture.whenStable();
    expect(symbols.get).toHaveBeenLastCalledWith('reward');
    fixture.destroy();
    resolve({ id: 'reward' });
    await delayed;
    expect(symbols.acquireObjectUrl).toHaveBeenCalledTimes(4);
  });

  it('duplicates, validates inline rename and only deletes after confirmation', async () => {
    const click = async (name: string) => {
      button(root.querySelector('article')!, name).click();
      await fixture.whenStable();
    };
    await click('•••');
    await click('Дублювати');
    expect(repo.duplicate).toHaveBeenCalledWith('one');
    await click('•••');
    await click('Перейменувати');
    enter(root, 'article input', ' ');
    await click('Зберегти');
    expect(repo.rename).not.toHaveBeenCalled();
    enter(root, 'article input', '  Ранок ');
    await click('Зберегти');
    expect(repo.rename).toHaveBeenCalledWith('one', 'Ранок');
    await click('•••');
    await click('Видалити');
    button(root, 'Скасувати').click();
    expect(repo.delete).not.toHaveBeenCalled();
    await click('Видалити');
    button(root.querySelector('dialog[open]')!, 'Видалити').click();
    expect(repo.delete).toHaveBeenCalledWith('one');
  });
});
