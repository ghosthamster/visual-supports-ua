import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { AppDb } from '../../core/db';
import type { SymbolRecord } from '../../core/models';
import { BoardRepository } from '../../core/services/board-repository';
import { PassportRepository } from '../../core/services/passport-repository';
import { StoryRepository } from '../../core/services/story-repository';
import { TalkBoardRepository } from '../../core/services/talk-board-repository';
import { WorksheetRepository } from '../../core/services/worksheet-repository';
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
  // Waits for the target to render first: on slow CI runners the list can lag a change-detection pass.
  const click = async (selector: string, index = 0) => {
    let target: HTMLElement | undefined;
    await vi.waitFor(() => {
      fixture.detectChanges();
      target = el.querySelectorAll<HTMLElement>(selector)[index];
      expect(target).toBeDefined();
    });
    target!.click();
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
    await click('.filters button', 1);
    expect(labels()).toEqual(['яблуко']);
    await click('.filters button', 2);
    expect(labels()).toEqual(['дім']);
  });

  it('toggles the favourite star', async () => {
    await click('[aria-label="Додати в улюблені: вода"]');
    await waitForUi(async () => {
      expect((await db.symbols.get('arasaac:2'))?.favourite).toBe(true);
      expect(el.querySelector('.filters button:nth-child(2)')?.textContent?.trim()).toBe(
        'Улюблені (2)',
      );
    });
  });

  it('renames a symbol and refuses an empty label', async () => {
    await click('[aria-label="Змінити підпис: вода"]');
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

  it('keeps the new deletion target if a previous close arrives after showModal', async () => {
    const dialog = el.querySelector<HTMLDialogElement>('.confirm-delete')!;
    await click('[aria-label="Видалити: дім"]');
    await waitForUi(() => expect(dialog.open).toBe(true));
    dialog.open = false;
    await click('[aria-label="Видалити: вода"]');
    await waitForUi(() => expect(dialog.open).toBe(true));
    dialog.dispatchEvent(new Event('close'));
    fixture.detectChanges();
    expect(dialog.querySelector('h2')?.textContent).toContain('Видалити «вода»?');
    await click('dialog .btn:not(.solid)');
    await waitForUi(() => expect(dialog.querySelector('h2')).toBeNull());
  });

  describe('«Замінити скрізь»', () => {
    const picker = () => el.querySelector<HTMLDialogElement>('dialog.picker')!;
    const question = () => el.querySelector<HTMLDialogElement>('app-replace-picture dialog')!;
    const button = (scope: Element, text: string) =>
      [...scope.querySelectorAll('button')].find((item) => item.textContent.trim() === text)!;
    /** Replaces «вода» by the photo «дім», up to the question. */
    async function pickHome() {
      await click('[aria-label="Замінити скрізь: вода"]');
      await waitForUi(() => expect(picker().open).toBe(true));
      await click('#picker-tab-photos');
      await click('dialog.picker app-symbol-tile button');
      await waitForUi(() => expect(button(picker(), 'Далі')).toBeDefined());
      picker().querySelector('form.confirm')!.dispatchEvent(new Event('submit'));
      await waitForUi(() => expect(question().open).toBe(true));
    }
    async function useWater() {
      const boards = TestBed.inject(BoardRepository);
      const water = { symbolId: 'arasaac:2', done: true };
      return boards.create('choice', {}, (board) => ({ ...board, title: 'Напої', items: [water] }));
    }

    it('asks once, replaces, and offers the way back', async () => {
      const { id } = await useWater();
      await pickHome();
      expect(question().textContent).toContain('Напої');
      expect((await db.boards.get(id))!.items[0].symbolId).toBe('arasaac:2');
      button(question(), 'Замінити').click();
      button(question(), 'Замінити').click();
      await waitForUi(async () => {
        expect((await db.boards.get(id))!.items[0]).toEqual({
          symbolId: 'photo:1',
          done: true,
          label: 'вода',
        });
        expect(el.querySelector('app-undo-offer [role="status"]')?.textContent).toBe(
          'Картинку «вода» замінено на 1 дошці.',
        );
      });
      button(el, 'Повернути картинку').click();
      await waitForUi(async () =>
        expect((await db.boards.get(id))!.items[0]).toEqual({ symbolId: 'arasaac:2', done: true }),
      );
    });

    it('shows the new list and asks again when another tab changed the uses', async () => {
      await useWater();
      await pickHome();
      const second = await useWater();
      button(question(), 'Замінити').click();
      await waitForUi(() => {
        expect(question().textContent).toContain('Дошки (2)');
        expect(question().querySelector('[role="alert"]')).not.toBeNull();
      });
      expect((await db.boards.get(second.id))!.items[0].symbolId).toBe('arasaac:2');
      button(question(), 'Замінити').click();
      await waitForUi(async () =>
        expect((await db.boards.get(second.id))!.items[0].symbolId).toBe('photo:1'),
      );
    });

    it('stays open with the reason when it fails', async () => {
      await useWater();
      await pickHome();
      vi.spyOn(db.boards, 'put').mockImplementationOnce(() => {
        throw new Error('disk');
      });
      button(question(), 'Замінити').click();
      await waitForUi(() =>
        expect(question().querySelector('.error')?.textContent).toContain('Нічого не змінено'),
      );
      expect(question().open).toBe(true);
    });

    it('says when the new picture has only an address and cannot be stored now', async () => {
      await useWater();
      vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
      await db.symbols.update('photo:1', {
        imageUrl: 'https://static.arasaac.org/pictograms/9.png',
      });
      await pickHome();
      await waitForUi(() => expect(question().textContent).toContain('Без інтернету'));
      vi.unstubAllGlobals();
    });

    it('opens no picker for a picture that is used nowhere', async () => {
      await click('[aria-label="Замінити скрізь: вода"]');
      await waitForUi(() => expect(question().textContent).toContain('Замінювати нічого'));
      expect(picker().open).toBe(false);
    });
  });

  it('deletes only after confirmation', async () => {
    await click('[aria-label="Видалити: дім"]');
    await waitForUi(() => {
      expect(el.querySelector('dialog')?.hasAttribute('open')).toBe(true);
      expect(el.querySelector('dialog h2')?.textContent).toContain('Видалити «дім»?');
    });
    await click('dialog .btn:not(.solid)');
    await waitForUi(async () => {
      expect(el.querySelector('dialog')?.hasAttribute('open')).toBe(false);
      expect(await db.symbols.count()).toBe(3);
    });

    await click('[aria-label="Видалити: дім"]');
    await waitForUi(() => {
      expect(el.querySelector('dialog')?.hasAttribute('open')).toBe(true);
    });
    await click('dialog .btn.solid');
    await waitForUi(async () => {
      expect(await db.symbols.get('photo:1')).toBeUndefined();
      expect(labels()).toEqual(['вода', 'яблуко']);
      expect(el.querySelector('dialog')?.hasAttribute('open')).toBe(false);
    });
  });

  describe('«Повернути картинку» after a delete', () => {
    const undoButton = () =>
      [...el.querySelectorAll('app-undo-offer button')].find((item) =>
        item.textContent.includes('Повернути картинку'),
      ) as HTMLElement | undefined;
    const status = () => el.querySelector('app-undo-offer [role="status"]')?.textContent;
    async function remove(label: string) {
      await click(`[aria-label="Видалити: ${label}"]`);
      await waitForUi(() => expect(el.querySelector('dialog')?.hasAttribute('open')).toBe(true));
      await click('dialog .btn.solid');
      await waitForUi(() => expect(undoButton()).toBeDefined());
    }

    it('gives back a picture that is used nowhere, with its star', async () => {
      await remove('яблуко');
      expect(labels()).toEqual(['вода', 'дім']);
      await waitForUi(() => expect(status()).toBe('Картинку «яблуко» видалено.'));
      undoButton()!.click();
      await waitForUi(() => expect(labels()).toEqual(['вода', 'дім', 'яблуко']));
      await waitForUi(() => expect(status()).toBe('Картинку повернуто.'));
      expect((await db.symbols.get('arasaac:1'))?.favourite).toBe(true);
    });

    it('says how many items it could not go back to', async () => {
      const boards = TestBed.inject(BoardRepository);
      const board = await boards.create('choice', {}, (made) => ({
        ...made,
        items: [{ symbolId: 'arasaac:1', done: false }],
      }));
      await remove('яблуко');
      await boards.rename(board.id, 'Інша назва');
      undoButton()!.click();
      await waitForUi(() =>
        expect(status()).toBe(
          'Картинку повернуто сюди, але не в матеріали, які ви потім змінили або видалили: 1.',
        ),
      );
      expect(labels()).toContain('яблуко');
      expect((await boards.get(board.id))?.items[0].symbolId).toBeNull();
    });
  });

  it('says exactly what a delete changes', async () => {
    await db.recordings.add({
      id: 'clip',
      blob: new Blob([new Uint8Array(1500)], { type: 'audio/webm' }),
      mimeType: 'audio/webm',
      durationMs: 10,
      createdAt: 1,
    });
    const water = { symbolId: 'arasaac:2', done: false };
    await TestBed.inject(BoardRepository).create('schedule', {}, (board) => ({
      ...board,
      title: 'Ранок',
      items: [{ ...water, label: 'Пити' }, { ...water, recordingId: 'clip' }, water],
    }));
    await TestBed.inject(TalkBoardRepository).create('Їдальня', [
      { symbolId: 'arasaac:2', label: 'вода' },
    ]);
    await click('[aria-label="Видалити: вода"]');
    const texts = (selector: string) =>
      [...el.querySelectorAll(selector)].map((item) => item.textContent.trim());
    await waitForUi(() => {
      expect(texts('dialog .uses li')).toEqual([
        'Дошки (1), 3 картки: «Ранок»',
        'Дошки спілкування (1), 1 картка: «Їдальня»',
      ]);
      expect(texts('dialog .loss')).toEqual([
        'Карток із підписом, яких дитина не побачить, доки ви не виберете іншу картинку: 1.',
        'Карток без підпису, які стануть порожніми: 2.',
        'Записів голосу, які зникнуть разом із ними: 1.',
        'Решта слів і записів голосу залишиться.',
      ]);
    });
  });

  it('does not promise that the words of a worksheet stay', async () => {
    await TestBed.inject(WorksheetRepository).create({
      title: 'Лото',
      kind: 'lotto',
      pictures: ['arasaac:2'],
      settings: { count: 4, labels: true, seed: 1, side: 2, boards: 2 },
    });
    await click('[aria-label="Видалити: вода"]');
    await waitForUi(() =>
      expect(
        [...el.querySelectorAll('dialog .loss')].map((item) => item.textContent.trim()),
      ).toEqual(['У завданнях картинка зникне разом із підписом.']),
    );
  });

  it('does not say that words go with the only picture of a story page', async () => {
    await TestBed.inject(StoryRepository).create({}, (story) => ({
      ...story,
      pages: [{ symbolIds: ['arasaac:2'], text: '' }],
    }));
    await click('[aria-label="Видалити: вода"]');
    await waitForUi(() =>
      expect(
        [...el.querySelectorAll('dialog .loss')].map((item) => item.textContent.trim()),
      ).toEqual([
        'Сторінок історій без тексту, які залишаться й без картинки: 1.',
        'Слова на картках і записи голосу залишаться.',
      ]),
    );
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
      await click('[aria-label="Видалити: вода"]');
      await waitForUi(() => {
        expect(el.querySelector('dialog')?.hasAttribute('open')).toBe(true);
        expect(el.querySelector('dialog .warning')?.textContent).toContain(
          'Ця картинка використовується на 2 дошках',
        );
      });
      const buttons = [...el.querySelectorAll('dialog .row .btn')].map((b) =>
        b.textContent?.trim(),
      );
      expect(buttons).toEqual(['Скасувати', 'Видалити й прибрати з дошок']);

      await click('dialog .row .btn:not(.solid)');
      await waitForUi(async () => {
        expect(el.querySelector('dialog')?.hasAttribute('open')).toBe(false);
        expect(await db.symbols.get('arasaac:2')).toBeDefined();
        expect((await boards.get(schedule.id))?.items[0].symbolId).toBe('arasaac:2');
      });

      await click('[aria-label="Видалити: вода"]');
      await waitForUi(() => {
        expect(el.querySelector('dialog')?.hasAttribute('open')).toBe(true);
      });
      await click('dialog .btn.solid');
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
      await click('[aria-label="Видалити: дім"]');
      await waitForUi(() => {
        expect(el.querySelector('dialog .warning')?.textContent).toContain(
          'використовується на 1 дошці',
        );
      });
      await click('dialog .btn:not(.solid)');
      await waitForUi(() => {
        expect(el.querySelector('dialog')?.hasAttribute('open')).toBe(false);
      });
      await click('[aria-label="Видалити: вода"]');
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
      await click('[aria-label="Видалити: вода"]');
      await waitForUi(() => {
        expect(opened).toEqual(['Видалити «вода»?']);
      });
    });

    it('aborts deletion and refreshes warning when another board starts using the symbol after confirmation opened', async () => {
      const boards = TestBed.inject(BoardRepository);
      const firstBoard = await boards.create('choice');
      firstBoard.items[0] = { symbolId: 'arasaac:2', done: false };
      await boards.save(firstBoard);

      await click('[aria-label="Видалити: вода"]');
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

      await click('dialog .btn.solid');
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
      await click('dialog .btn.solid');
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

      await click('[aria-label="Видалити: дім"]');
      await waitForUi(() => {
        expect(el.querySelector('dialog .warning')?.textContent).toContain(
          'Ця картинка використовується у 2 історіях',
        );
        expect(el.querySelector('dialog .solid')?.textContent?.trim()).toBe(
          'Видалити й прибрати з історій',
        );
      });

      await click('dialog .btn.solid');
      await waitForUi(async () => {
        expect(await db.symbols.get('photo:1')).toBeUndefined();
        expect((await stories.get(first.id))?.pages[0].symbolIds).toEqual(['arasaac:1']);
        expect((await stories.get(second.id))?.pages[0].symbolIds).toEqual([]);
        expect(labels()).toEqual(['вода', 'яблуко']);
      });
    });

    it('asks for confirmation again when a hidden talk cell starts using the symbol', async () => {
      const talk = TestBed.inject(TalkBoardRepository);
      await click('[aria-label="Видалити: дім"]');
      await waitForUi(() =>
        expect(el.querySelector('dialog .solid')?.textContent?.trim()).toBe('Видалити'),
      );
      const board = await talk.create();
      board.cells[9] = { symbolId: 'photo:1', label: 'дім' };
      const saved = await talk.save({ ...board, size: '2×2' });

      await click('dialog .btn.solid');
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
      await click('dialog .btn.solid');
      await waitForUi(async () => {
        expect(await db.symbols.get('photo:1')).toBeUndefined();
        expect(await talk.get(board.id)).toEqual(saved);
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

      await click('[aria-label="Видалити: дім"]');
      await waitForUi(() => {
        const warning = el.querySelector('dialog .warning')?.textContent ?? '';
        expect(warning).toContain('на 1 дошці');
        expect(warning).toContain('в 1 історії');
        expect(warning).toContain('на 1 дошці спілкування');
        expect(el.querySelector('dialog .solid')?.textContent?.trim()).toBe(
          'Видалити й прибрати з дошок, історій та дошок спілкування',
        );
      });

      await click('dialog .btn.solid');
      await waitForUi(async () => {
        expect(await db.symbols.get('photo:1')).toBeUndefined();
        expect((await boards.get(board.id))?.items[0].symbolId).toBeNull();
        expect((await talk.get(grid.id))?.cells.slice(0, 3)).toEqual([cell, other, cell]);
        expect((await stories.get(story.id))?.pages[0].symbolIds).toEqual([]);
      });
    });

    it('shows the passports that use a symbol and clears the photo and items on delete', async () => {
      const passports = TestBed.inject(PassportRepository);
      const first = await passports.create({
        name: 'Марійка',
        photoId: 'photo:1',
        sections: { likes: [{ text: 'Будинок', symbolId: 'photo:1' }] },
      });
      await click('[aria-label="Видалити: дім"]');
      await waitForUi(() => {
        expect(el.querySelector('dialog .warning')?.textContent).toContain('в 1 паспорті');
        expect(el.querySelector('dialog .solid')?.textContent?.trim()).toBe(
          'Видалити й прибрати з паспортів',
        );
      });
      // A second passport appears while the dialog is open: the warning refreshes first.
      const second = await passports.create({
        name: 'Іван',
        sections: { calming: [{ text: '', symbolId: 'photo:1' }] },
      });
      await click('dialog .btn.solid');
      await waitForUi(() =>
        expect(el.querySelector('dialog .warning')?.textContent).toContain('у 2 паспортах'),
      );
      expect(await db.symbols.get('photo:1')).toBeDefined();

      await click('dialog .btn.solid');
      await waitForUi(async () => {
        expect(await db.symbols.get('photo:1')).toBeUndefined();
        expect((await passports.get(first.id))?.photoId).toBeNull();
        expect((await passports.get(first.id))?.sections.likes).toEqual([
          { text: 'Будинок', symbolId: null },
        ]);
        expect((await passports.get(second.id))?.sections.calming).toEqual([]);
      });
    });

    it('re-checks usage inside the transaction and refuses silent deletion if a story starts using it', async () => {
      const stories = TestBed.inject(StoryRepository);
      await click('[aria-label="Видалити: дім"]');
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

      await click('dialog .btn.solid');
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

      await click('[aria-label="Видалити: дім"]');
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

      await click('dialog .btn.solid');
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
