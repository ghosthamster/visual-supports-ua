import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { AppDb } from '../../core/db';
import type { SymbolRecord } from '../../core/models';
import { BoardRepository } from '../../core/services/board-repository';
import { StoryRepository } from '../../core/services/story-repository';
import { TalkBoardRepository } from '../../core/services/talk-board-repository';
import { setupTestDb } from '../../core/services/test-db';
import { SymbolsPage } from './symbols-page';

function symbol(over: Partial<SymbolRecord>): SymbolRecord {
  return {
    id: 'arasaac:1',
    source: 'arasaac',
    sourceId: '1',
    labelUk: 'яблуко',
    keywords: [],
    attribution: '',
    ...over,
  };
}

describe('SymbolsPage', () => {
  let db: AppDb;
  let fixture: ComponentFixture<SymbolsPage>;
  let el: HTMLElement;

  const waitForUi = async (assertion: () => void | Promise<void>) => {
    await vi.waitFor(async () => {
      fixture.detectChanges();
      await assertion();
    });
  };
  const labels = () => [...el.querySelectorAll('.tile .cap')].map((cap) => cap.textContent?.trim());
  const click = (selector: string, index = 0) => {
    el.querySelectorAll<HTMLElement>(selector)[index].click();
    fixture.detectChanges();
  };

  beforeEach(async () => {
    db = setupTestDb();
    URL.createObjectURL = vi.fn().mockReturnValue('blob:x');
    URL.revokeObjectURL = vi.fn();
    await db.symbols.bulkAdd([
      symbol({ id: 'arasaac:1', labelUk: 'яблуко', favourite: true }),
      symbol({ id: 'photo:1', source: 'photo', labelUk: 'дім' }),
      symbol({ id: 'arasaac:2', labelUk: 'вода' }),
    ]);
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    fixture = TestBed.createComponent(SymbolsPage);
    el = fixture.nativeElement;
    await waitForUi(() => {
      expect(labels()).toEqual(['вода', 'дім', 'яблуко']);
    });
  });
  afterEach(async () => {
    TestBed.resetTestingModule();
    await db.delete();
  });

  it('lists the library sorted by label and filters it', async () => {
    expect(labels()).toEqual(['вода', 'дім', 'яблуко']);
    const filters = [...el.querySelectorAll('.filters button')].map((b) => b.textContent?.trim());
    expect(filters).toEqual(['Усі (3)', 'Улюблені (1)', 'Фото (1)']);
    click('.filters button', 1);
    expect(labels()).toEqual(['яблуко']);
    click('.filters button', 2);
    expect(labels()).toEqual(['дім']);
  });

  it('toggles the favourite star', async () => {
    click('[aria-label="Додати в улюблені: вода"]');
    await waitForUi(async () => {
      expect((await db.symbols.get('arasaac:2'))?.favourite).toBe(true);
      expect(el.querySelector('.filters button:nth-child(2)')?.textContent?.trim()).toBe(
        'Улюблені (2)',
      );
    });
  });

  it('renames a symbol and refuses an empty label', async () => {
    click('[aria-label="Змінити підпис: вода"]');
    const input = el.querySelector<HTMLInputElement>('.rename input')!;
    input.value = '  ';
    input.dispatchEvent(new Event('input'));
    el.querySelector<HTMLFormElement>('.rename')!.dispatchEvent(new Event('submit'));
    await waitForUi(async () => {
      expect(el.querySelector('[role=alert]')?.textContent).toContain('Введіть підпис.');
      expect((await db.symbols.get('arasaac:2'))?.labelUk).toBe('вода');
    });

    input.value = 'питна вода';
    input.dispatchEvent(new Event('input'));
    el.querySelector<HTMLFormElement>('.rename')!.dispatchEvent(new Event('submit'));
    await waitForUi(async () => {
      expect((await db.symbols.get('arasaac:2'))?.labelUk).toBe('питна вода');
      expect(el.querySelector('.rename')).toBeNull();
    });
  });

  it('deletes only after confirmation', async () => {
    click('[aria-label="Видалити: дім"]');
    await waitForUi(() => {
      expect(el.querySelector('dialog')?.hasAttribute('open')).toBe(true);
      expect(el.querySelector('dialog h2')?.textContent).toContain('Видалити «дім»?');
    });
    click('dialog .btn:not(.solid)');
    await waitForUi(async () => {
      expect(el.querySelector('dialog')?.hasAttribute('open')).toBe(false);
      expect(await db.symbols.count()).toBe(3);
    });

    click('[aria-label="Видалити: дім"]');
    await waitForUi(() => {
      expect(el.querySelector('dialog')?.hasAttribute('open')).toBe(true);
    });
    click('dialog .btn.solid');
    await waitForUi(async () => {
      expect(await db.symbols.get('photo:1')).toBeUndefined();
      expect(labels()).toEqual(['вода', 'яблуко']);
      expect(el.querySelector('dialog')?.hasAttribute('open')).toBe(false);
    });
  });

  describe('deleting a symbol that boards use', () => {
    async function useOnBoards() {
      const boards = TestBed.inject(BoardRepository);
      const schedule = await boards.create('schedule');
      schedule.items[0] = { symbolId: 'arasaac:2', done: true };
      await boards.save(schedule);
      const token = await boards.create('token');
      token.style.tokenShape = 'arasaac:2';
      await boards.save(token);
      return { boards, schedule, token };
    }

    it('warns how many boards use it and only deletes with «Видалити й прибрати з дошок»', async () => {
      const { boards, schedule, token } = await useOnBoards();
      click('[aria-label="Видалити: вода"]');
      await waitForUi(() => {
        expect(el.querySelector('dialog')?.hasAttribute('open')).toBe(true);
        expect(el.querySelector('dialog .warning')?.textContent).toContain(
          'Цей символ використовується на 2 дошках',
        );
      });
      const buttons = [...el.querySelectorAll('dialog .row .btn')].map((b) =>
        b.textContent?.trim(),
      );
      expect(buttons).toEqual(['Скасувати', 'Видалити й прибрати з дошок']);

      click('dialog .row .btn:not(.solid)');
      await waitForUi(async () => {
        expect(el.querySelector('dialog')?.hasAttribute('open')).toBe(false);
        expect(await db.symbols.get('arasaac:2')).toBeDefined();
        expect((await boards.get(schedule.id))?.items[0].symbolId).toBe('arasaac:2');
      });

      click('[aria-label="Видалити: вода"]');
      await waitForUi(() => {
        expect(el.querySelector('dialog')?.hasAttribute('open')).toBe(true);
      });
      click('dialog .btn.solid');
      await waitForUi(async () => {
        expect(await db.symbols.get('arasaac:2')).toBeUndefined();
        expect((await boards.get(schedule.id))?.items[0]).toEqual({ symbolId: null, done: false });
        expect((await boards.get(token.id))?.style.tokenShape).toBe('star');
        expect(labels()).toEqual(['дім', 'яблуко']);
      });
    });

    it('says «на 1 дошці» for a single board and nothing when no board uses it', async () => {
      const boards = TestBed.inject(BoardRepository);
      const board = await boards.create('choice');
      board.items[0] = { symbolId: 'photo:1', done: false };
      await boards.save(board);
      click('[aria-label="Видалити: дім"]');
      await waitForUi(() => {
        expect(el.querySelector('dialog .warning')?.textContent).toContain(
          'використовується на 1 дошці',
        );
      });
      click('dialog .btn:not(.solid)');
      await waitForUi(() => {
        expect(el.querySelector('dialog')?.hasAttribute('open')).toBe(false);
      });
      click('[aria-label="Видалити: вода"]');
      await waitForUi(() => {
        expect(el.querySelector('dialog')?.hasAttribute('open')).toBe(true);
        expect(el.querySelector('dialog .warning')).toBeNull();
        expect(el.querySelector('dialog .solid')?.textContent?.trim()).toBe('Видалити');
      });
    });

    it('opens the dialog only after its content has rendered', async () => {
      const dialog = el.querySelector('dialog')!;
      const opened: (string | null | undefined)[] = [];
      dialog.showModal = function (this: HTMLDialogElement) {
        opened.push(this.querySelector('h2')?.textContent);
        this.setAttribute('open', '');
      };
      click('[aria-label="Видалити: вода"]');
      await waitForUi(() => {
        expect(opened).toEqual(['Видалити «вода»?']);
      });
    });

    it('aborts deletion and refreshes warning when another board starts using the symbol after confirmation opened', async () => {
      const boards = TestBed.inject(BoardRepository);
      const firstBoard = await boards.create('choice');
      firstBoard.items[0] = { symbolId: 'arasaac:2', done: false };
      await boards.save(firstBoard);

      click('[aria-label="Видалити: вода"]');
      await waitForUi(() => {
        expect(el.querySelector('dialog')?.hasAttribute('open')).toBe(true);
        expect(el.querySelector('dialog .warning')?.textContent).toContain(
          'використовується на 1 дошці',
        );
      });

      // Another tab adds the symbol to a second board before the teacher confirms.
      const secondBoard = await boards.create('schedule');
      secondBoard.items[0] = { symbolId: 'arasaac:2', done: false };
      await boards.save(secondBoard);

      click('dialog .btn.solid');
      await waitForUi(async () => {
        // Must abort and keep both boards intact, refreshing the warning to 2 boards.
        expect(await db.symbols.get('arasaac:2')).toBeDefined();
        expect((await boards.get(firstBoard.id))?.items[0].symbolId).toBe('arasaac:2');
        expect((await boards.get(secondBoard.id))?.items[0].symbolId).toBe('arasaac:2');
        expect(el.querySelector('dialog')?.hasAttribute('open')).toBe(true);
        expect(el.querySelector('dialog .warning')?.textContent).toContain(
          'використовується на 2 дошках',
        );
      });

      // Confirming again with the refreshed snapshot deletes the symbol and clears both boards.
      click('dialog .btn.solid');
      await waitForUi(async () => {
        expect(await db.symbols.get('arasaac:2')).toBeUndefined();
        expect((await boards.get(firstBoard.id))?.items[0].symbolId).toBeNull();
        expect((await boards.get(secondBoard.id))?.items[0].symbolId).toBeNull();
        expect(el.querySelector('dialog')?.hasAttribute('open')).toBe(false);
      });
    });
  });

  describe('deleting a symbol that stories use', () => {
    it('warns how many stories use it and removes story references atomically with deletion', async () => {
      const stories = TestBed.inject(StoryRepository);
      const first = await stories.create({}, (s) => ({
        ...s,
        title: 'Історія 1',
        pages: [{ symbolIds: ['photo:1', 'arasaac:1'], text: 'Перша' }],
      }));
      const second = await stories.create({}, (s) => ({
        ...s,
        title: 'Історія 2',
        pages: [{ symbolIds: ['photo:1'], text: 'Друга' }],
      }));

      click('[aria-label="Видалити: дім"]');
      await waitForUi(() => {
        expect(el.querySelector('dialog .warning')?.textContent).toContain(
          'Цей символ використовується у 2 історіях',
        );
        expect(el.querySelector('dialog .solid')?.textContent?.trim()).toBe(
          'Видалити й прибрати з історій',
        );
      });

      click('dialog .btn.solid');
      await waitForUi(async () => {
        expect(await db.symbols.get('photo:1')).toBeUndefined();
        expect((await stories.get(first.id))?.pages[0].symbolIds).toEqual(['arasaac:1']);
        expect((await stories.get(second.id))?.pages[0].symbolIds).toEqual([]);
        expect(labels()).toEqual(['вода', 'яблуко']);
      });
    });

    it('asks for confirmation again when a hidden talk cell starts using the symbol', async () => {
      const talk = TestBed.inject(TalkBoardRepository);
      click('[aria-label="Видалити: дім"]');
      await waitForUi(() =>
        expect(el.querySelector('dialog .solid')?.textContent?.trim()).toBe('Видалити'),
      );
      const board = await talk.create();
      board.cells[9] = { symbolId: 'photo:1', label: 'дім' };
      const saved = await talk.save({ ...board, size: '2×2' });

      click('dialog .btn.solid');
      await waitForUi(() => {
        expect(el.querySelector('dialog .warning')?.textContent).toContain(
          'на 1 дошці спілкування',
        );
        expect(el.querySelector('dialog .solid')?.textContent?.trim()).toBe(
          'Видалити й прибрати з дошок спілкування',
        );
      });
      expect(await db.symbols.get('photo:1')).toBeDefined();
      expect(await talk.get(board.id)).toEqual(saved);
      click('dialog .btn.solid');
      await waitForUi(async () => {
        expect(await db.symbols.get('photo:1')).toBeUndefined();
        const cleared = await talk.get(board.id);
        expect(cleared?.cells[9]).toBeNull();
        expect(cleared?.updatedAt).toBeGreaterThan(saved.updatedAt);
      });
    });

    it('counts boards, stories and talk boards and clears all references in one transaction', async () => {
      const boards = TestBed.inject(BoardRepository);
      const stories = TestBed.inject(StoryRepository);
      const talk = TestBed.inject(TalkBoardRepository);
      const cell = { symbolId: 'photo:1', label: 'дім' };
      const other = { symbolId: 'arasaac:1', label: 'яблуко' };
      const grid = await talk.create('Моя дошка', [cell, other, cell]);
      const board = await boards.create('choice');
      board.items[0] = { symbolId: 'photo:1', done: false };
      await boards.save(board);
      const story = await stories.create({}, (s) => ({
        ...s,
        pages: [{ symbolIds: ['photo:1'], text: 'Сторінка' }],
      }));

      click('[aria-label="Видалити: дім"]');
      await waitForUi(() => {
        const warning = el.querySelector('dialog .warning')?.textContent ?? '';
        expect(warning).toContain('на 1 дошці');
        expect(warning).toContain('в 1 історії');
        expect(warning).toContain('на 1 дошці спілкування');
        expect(el.querySelector('dialog .solid')?.textContent?.trim()).toBe(
          'Видалити й прибрати з дошок, історій та дошок спілкування',
        );
      });

      click('dialog .btn.solid');
      await waitForUi(async () => {
        expect(await db.symbols.get('photo:1')).toBeUndefined();
        expect((await boards.get(board.id))?.items[0].symbolId).toBeNull();
        expect((await talk.get(grid.id))?.cells.slice(0, 3)).toEqual([null, other, null]);
        expect((await stories.get(story.id))?.pages[0].symbolIds).toEqual([]);
      });
    });

    it('re-checks usage inside the transaction and refuses silent deletion if a story starts using it', async () => {
      const stories = TestBed.inject(StoryRepository);
      click('[aria-label="Видалити: дім"]');
      await waitForUi(() => {
        expect(el.querySelector('dialog')?.hasAttribute('open')).toBe(true);
        expect(el.querySelector('dialog .warning')).toBeNull();
        expect(el.querySelector('dialog .solid')?.textContent?.trim()).toBe('Видалити');
      });

      // Another tab adds the photo to a story while the confirmation dialog is open.
      await stories.create({}, (s) => ({
        ...s,
        pages: [{ symbolIds: ['photo:1'], text: 'Щойно додано' }],
      }));

      click('dialog .btn.solid');
      await waitForUi(async () => {
        // Symbol must NOT be deleted; dialog stays open with the updated story warning.
        expect(await db.symbols.get('photo:1')).toBeDefined();
        expect(el.querySelector('dialog')?.hasAttribute('open')).toBe(true);
        expect(el.querySelector('dialog .warning')?.textContent).toContain(
          'використовується в 1 історії',
        );
        expect(el.querySelector('dialog .solid')?.textContent?.trim()).toBe(
          'Видалити й прибрати з історій',
        );
      });
    });

    it('aborts deletion and refreshes warning when another story starts using an already-used symbol', async () => {
      const stories = TestBed.inject(StoryRepository);
      const first = await stories.create({}, (s) => ({
        ...s,
        title: 'Перша історія',
        pages: [{ symbolIds: ['photo:1'], text: 'Перша' }],
      }));

      click('[aria-label="Видалити: дім"]');
      await waitForUi(() => {
        expect(el.querySelector('dialog .warning')?.textContent).toContain(
          'використовується в 1 історії',
        );
      });

      // Another tab adds the symbol to a second story before confirmation.
      const second = await stories.create({}, (s) => ({
        ...s,
        title: 'Друга історія',
        pages: [{ symbolIds: ['photo:1'], text: 'Друга' }],
      }));

      click('dialog .btn.solid');
      await waitForUi(async () => {
        expect(await db.symbols.get('photo:1')).toBeDefined();
        expect((await stories.get(first.id))?.pages[0].symbolIds).toEqual(['photo:1']);
        expect((await stories.get(second.id))?.pages[0].symbolIds).toEqual(['photo:1']);
        expect(el.querySelector('dialog')?.hasAttribute('open')).toBe(true);
        expect(el.querySelector('dialog .warning')?.textContent).toContain(
          'використовується у 2 історіях',
        );
      });
    });
  });
});
