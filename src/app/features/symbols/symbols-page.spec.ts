import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { AppDb } from '../../core/db';
import type { SymbolRecord } from '../../core/models';
import { BoardRepository } from '../../core/services/board-repository';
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

  async function settle() {
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 20));
    fixture.detectChanges();
  }
  const labels = () => [...el.querySelectorAll('.tile .cap')].map((cap) => cap.textContent?.trim());
  const click = async (selector: string, index = 0) => {
    el.querySelectorAll<HTMLElement>(selector)[index].click();
    await settle();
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
    fixture.detectChanges();
    await settle();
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
    expect((await db.symbols.get('arasaac:2'))?.favourite).toBe(true);
    expect(el.querySelector('.filters button:nth-child(2)')?.textContent?.trim()).toBe(
      'Улюблені (2)',
    );
  });

  it('renames a symbol and refuses an empty label', async () => {
    await click('[aria-label="Змінити підпис: вода"]');
    const input = el.querySelector<HTMLInputElement>('.rename input')!;
    input.value = '  ';
    input.dispatchEvent(new Event('input'));
    el.querySelector<HTMLFormElement>('.rename')!.dispatchEvent(new Event('submit'));
    await settle();
    expect(el.querySelector('[role=alert]')?.textContent).toContain('Введіть підпис.');
    expect((await db.symbols.get('arasaac:2'))?.labelUk).toBe('вода');

    input.value = 'питна вода';
    input.dispatchEvent(new Event('input'));
    el.querySelector<HTMLFormElement>('.rename')!.dispatchEvent(new Event('submit'));
    await settle();
    expect((await db.symbols.get('arasaac:2'))?.labelUk).toBe('питна вода');
    expect(el.querySelector('.rename')).toBeNull();
  });

  it('deletes only after confirmation', async () => {
    await click('[aria-label="Видалити: дім"]');
    expect(el.querySelector('dialog')?.hasAttribute('open')).toBe(true);
    expect(el.querySelector('dialog h2')?.textContent).toContain('Видалити «дім»?');
    await click('dialog .btn:not(.solid)');
    expect(await db.symbols.count()).toBe(3);

    await click('[aria-label="Видалити: дім"]');
    await click('dialog .btn.solid');
    expect(await db.symbols.get('photo:1')).toBeUndefined();
    expect(labels()).toEqual(['вода', 'яблуко']);
    expect(el.querySelector('dialog')?.hasAttribute('open')).toBe(false);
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
      expect(el.querySelector('dialog')?.hasAttribute('open')).toBe(true);
      expect(el.querySelector('dialog .warning')?.textContent).toContain(
        'Цей символ використовується на 2 дошках',
      );
      const buttons = [...el.querySelectorAll('dialog .row .btn')].map((b) =>
        b.textContent?.trim(),
      );
      expect(buttons).toEqual(['Скасувати', 'Видалити й прибрати з дошок']);

      await click('dialog .row .btn:not(.solid)');
      expect(await db.symbols.get('arasaac:2')).toBeDefined();
      expect((await boards.get(schedule.id))?.items[0].symbolId).toBe('arasaac:2');

      await click('[aria-label="Видалити: вода"]');
      await click('dialog .btn.solid');
      expect(await db.symbols.get('arasaac:2')).toBeUndefined();
      expect((await boards.get(schedule.id))?.items[0]).toEqual({ symbolId: null, done: false });
      expect((await boards.get(token.id))?.style.tokenShape).toBe('star');
      expect(labels()).toEqual(['дім', 'яблуко']);
    });

    it('says «на 1 дошці» for a single board and nothing when no board uses it', async () => {
      const boards = TestBed.inject(BoardRepository);
      const board = await boards.create('choice');
      board.items[0] = { symbolId: 'photo:1', done: false };
      await boards.save(board);
      await click('[aria-label="Видалити: дім"]');
      expect(el.querySelector('dialog .warning')?.textContent).toContain(
        'використовується на 1 дошці',
      );
      await click('dialog .btn:not(.solid)');
      await click('[aria-label="Видалити: вода"]');
      expect(el.querySelector('dialog .warning')).toBeNull();
      expect(el.querySelector('dialog .solid')?.textContent?.trim()).toBe('Видалити');
    });

    it('opens the dialog only after its content has rendered', async () => {
      const dialog = el.querySelector('dialog')!;
      const opened: (string | null | undefined)[] = [];
      dialog.showModal = function (this: HTMLDialogElement) {
        opened.push(this.querySelector('h2')?.textContent);
        this.setAttribute('open', '');
      };
      await click('[aria-label="Видалити: вода"]');
      expect(opened).toEqual(['Видалити «вода»?']);
    });
  });
});
