import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { type Navigation, provideRouter, Router } from '@angular/router';
import { BehaviorSubject, type Observable, of, Subject, throwError } from 'rxjs';
import type { Board, SymbolRecord } from '../../core/models';
import { type BackupReason, BackupReminder } from '../../core/services/backup-reminder';
import { MORE_NAV_ITEMS, PRIMARY_NAV_ITEMS } from '../../app';
import { BoardRepository } from '../../core/services/board-repository';
import { BoardShareService } from '../../core/services/board-share.service';
import { ShareError, type SharePayload } from '../../core/share/board-share';
import { ChildProfileRepository } from '../../core/services/child-profile-repository';
import { SymbolLibraryService } from '../../core/services/symbol-library.service';
import { BoardTemplateService } from './board-template.service';
import { FEATURED_TEMPLATES, TEMPLATE_COUNT } from './board-templates';
import { BOARD_TEMPLATES } from './board-templates.gallery';
import { BOARDS_TIMEOUT_MS, Library } from './library';
import { button, enter, setupDialogs } from './test-controls';

describe('Library', () => {
  let fixture: ComponentFixture<Library>;
  let root: HTMLElement;
  const boards = new BehaviorSubject<Board[]>([]);
  const repo = {
    boards,
    create: vi.fn(),
    rename: vi.fn(),
    duplicateForEach: vi.fn(),
    delete: vi.fn(),
  };
  const reminder = { check: vi.fn(), snooze: vi.fn() };
  const templateService = { create: vi.fn() };
  const symbols = {
    pictureWords: of(new Map([['a', 'чистити зуби']])),
    get: vi.fn(),
    acquireObjectUrl: vi.fn(),
    releaseObjectUrl: vi.fn(),
  };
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
    localStorage.clear();
    vi.resetAllMocks();
    boards.next([board]);
    repo.create.mockResolvedValue(board);
    templateService.create.mockResolvedValue(board);
    symbols.get.mockImplementation(async (id: string) => ({ id, imageBlob: new Blob() }));
    symbols.acquireObjectUrl.mockImplementation(({ id }: SymbolRecord) => 'blob:' + id);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: BoardRepository, useValue: repo },
        { provide: BackupReminder, useValue: reminder },
        {
          provide: ChildProfileRepository,
          useValue: {
            profiles: of([
              { id: 'p', displayName: 'Лев' },
              { id: 's', displayName: 'Соня' },
            ]),
          },
        },
        { provide: SymbolLibraryService, useValue: symbols },
        { provide: BoardTemplateService, useValue: templateService },
      ],
    });
    fixture = TestBed.createComponent(Library);
    root = fixture.nativeElement;
    await fixture.whenStable();
    setupDialogs(root);
  });

  describe('the reminder of a backup copy', () => {
    async function open(answer: Promise<BackupReason | undefined> | undefined) {
      reminder.check.mockReturnValue(answer);
      const page = TestBed.createComponent(Library);
      const el = page.nativeElement as HTMLElement;
      document.body.append(el);
      await page.whenStable();
      return { page, el, note: () => el.querySelector('app-backup-note') };
    }

    it('is not there, and nothing waits for it, when none is due', async () => {
      const { page, el, note } = await open(undefined);
      expect(note()).toBeNull();
      expect(el.querySelectorAll('app-board-card')).toHaveLength(1);
      page.destroy();
    });

    it('is decided before the list is drawn', async () => {
      let decide!: (reason: BackupReason) => void;
      const { page, el, note } = await open(new Promise((resolve) => (decide = resolve)));
      expect(el.querySelector('app-board-card')).toBeNull();
      decide({});
      await vi.waitFor(() => expect(note()).not.toBeNull());
      expect(el.querySelectorAll('app-board-card')).toHaveLength(1);
      expect(note()!.textContent).toContain('Збережіть копію своїх матеріалів');
      expect(note()!.querySelector('a')!.getAttribute('href')).toBe('/settings#backup');
      page.destroy();
    });

    it('gives the date of a restore as that, not as the date of the file', async () => {
      const at = new Date(2026, 10, 3).getTime();
      const { page, note } = await open(Promise.resolve({ copy: { at, restored: true } }));
      await vi.waitFor(() => expect(note()).not.toBeNull());
      expect(note()!.textContent).toContain('3 листопада 2026 р. дані відновлено з копії.');
      page.destroy();
    });

    it('goes away for a while and leaves the focus at the list', async () => {
      const at = new Date(2026, 10, 3).getTime();
      const { page, note } = await open(Promise.resolve({ copy: { at } }));
      await vi.waitFor(() => expect(note()).not.toBeNull());
      expect(note()!.textContent).toContain('Остання копія: 3 листопада 2026 р.');
      note()!.querySelector('button')!.click();
      await page.whenStable();
      expect(reminder.snooze).toHaveBeenCalledOnce();
      expect(note()).toBeNull();
      expect(document.activeElement?.id).toBe('saved');
      page.destroy();
    });
  });

  it('creates all five templates and navigates to the editor', async () => {
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const tiles = root.querySelectorAll<HTMLButtonElement>('.tile');
    expect(tiles).toHaveLength(5);
    for (const tile of tiles) {
      tile.click();
      await fixture.whenStable();
    }
    expect(repo.create.mock.calls).toEqual([
      ['firstThen'],
      ['schedule'],
      ['token'],
      ['choice'],
      ['week'],
    ]);
    expect(navigate).toHaveBeenCalledTimes(5);
    expect(navigate).toHaveBeenCalledWith(['/board', 'one', 'edit']);
    enter(root, 'select', 'p');
    tiles[0].click();
    await fixture.whenStable();
    expect(repo.create).toHaveBeenLastCalledWith('firstThen', { childProfileId: 'p' });
  });

  it('lists the ready templates with crossorigin preview pictures and a type badge', () => {
    const section = root.querySelector('section[aria-labelledby=ready]')!;
    expect(section.querySelector('h2')!.textContent).toBe('Готові шаблони');
    const tiles = section.querySelectorAll<HTMLButtonElement>('.template-tile');
    // The home shows the six featured boards; the rest are in the gallery.
    expect(tiles).toHaveLength(6);
    expect(tiles).toHaveLength(FEATURED_TEMPLATES.length);
    expect(tiles[0].textContent).toContain('Ранкова рутина');
    expect(tiles[0].querySelector('.badge')!.textContent).toBe('Розклад');
    for (const tile of tiles) {
      const pictures = tile.querySelectorAll('img');
      expect(pictures.length).toBeGreaterThanOrEqual(2);
      expect(pictures.length).toBeLessThanOrEqual(4);
      pictures.forEach((img) => {
        expect(img.getAttribute('crossorigin')).toBe('anonymous');
        expect(img.src).toMatch(/^https:\/\/static\.arasaac\.org\/pictograms\/\d+\/\d+_300\.png$/);
      });
    }
  });

  it('shows saved boards before the templates, and keeps that order after the last one is deleted', async () => {
    const order = () =>
      [...root.querySelectorAll('section > h2, section > .row > h2')].map((heading) =>
        heading.textContent?.trim(),
      );
    expect(order()).toEqual(['Збережені дошки', 'Створити', 'Готові шаблони']);

    // Deleting the last board must not move the saved section (focus goes to its heading).
    boards.next([]);
    await fixture.whenStable();
    expect(order()).toEqual(['Збережені дошки', 'Створити', 'Готові шаблони']);
  });

  describe('with many boards', () => {
    const many = Array.from({ length: 30 }, (_, i) => ({
      ...board,
      id: `b${i}`,
      title: `Дошка ${i + 1}`,
    }));
    const cards = () => [...root.querySelectorAll('app-board-card')];
    const card = (title: string) => root.querySelector(`article[aria-label="${title}"]`)!;
    const search = (text: string) => {
      enter(root, 'input[type=search]', text);
      fixture.detectChanges();
    };
    const allDrawn = () => vi.waitFor(() => expect(cards()).toHaveLength(30));

    it('draws the first cards at once and the others soon after, in their places', async () => {
      boards.next(many);
      fixture.detectChanges();
      expect(cards().length).toBeLessThan(20);
      expect(root.querySelector('.cards')!.children).toHaveLength(30);
      const first = card('Дошка 1');
      await allDrawn();
      expect(root.querySelector('.later')).toBeNull();
      expect(card('Дошка 1')).toBe(first);
      expect(cards().map((el) => el.querySelector('h3')!.textContent)).toEqual(
        many.map(({ title }) => title),
      );
    });

    it('keeps a card that a search found, with its open form, when the search is cleared', async () => {
      boards.next(many);
      await allDrawn();
      search('29');
      expect(cards()).toHaveLength(1);
      const found = card('Дошка 29');
      button(found as HTMLElement, '•••').click();
      fixture.detectChanges();
      button(found as HTMLElement, 'Перейменувати').click();
      fixture.detectChanges();
      search('');
      expect(cards().length).toBeLessThan(20);
      expect(card('Дошка 29')).toBe(found);
      expect(found.querySelector('form')).not.toBeNull();
      await allDrawn();
    });

    it('ticks a board whose card is not drawn yet as soon as it is', async () => {
      boards.next(many);
      await allDrawn();
      button(root, 'Надрукувати кілька').click();
      fixture.detectChanges();
      card('Дошка 30').querySelector<HTMLInputElement>('input[type=checkbox]')!.click();
      search('Дошка 1');
      search('');
      const text = () => root.querySelector('.print-bar [role=status]')!.textContent;
      expect(text()).toBe('Вибрано дошок: 1');
      await allDrawn();
      expect(card('Дошка 30').querySelector('input')!.checked).toBe(true);
    });

    it('draws all of them at once after the Back button', () => {
      const router = TestBed.inject(Router);
      vi.spyOn(router, 'currentNavigation').mockReturnValue({
        trigger: 'popstate',
        extras: {},
      } as Navigation);
      boards.next(many);
      const back = TestBed.createComponent(Library);
      back.detectChanges();
      expect(back.nativeElement.querySelectorAll('app-board-card')).toHaveLength(30);
      back.destroy();
    });
  });

  it('links to the gallery with the total number of ready boards', () => {
    const link = root.querySelector<HTMLAnchorElement>('section[aria-labelledby=ready] a');
    expect(link!.getAttribute('href')).toBe('/templates');
    expect(link!.textContent!.trim()).toBe(`Усі готові дошки (${TEMPLATE_COUNT})`);
    expect(BOARD_TEMPLATES.length).toBeGreaterThan(FEATURED_TEMPLATES.length);
  });

  it('creates a board from a template tile, for the selected profile, and opens the editor', async () => {
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const tiles = root.querySelectorAll<HTMLButtonElement>('.template-tile');
    tiles[3].click();
    // The template service is imported on demand, which whenStable() does not wait for.
    await vi.waitFor(() => expect(navigate).toHaveBeenCalledWith(['/board', 'one', 'edit']));
    expect(templateService.create).toHaveBeenCalledWith(FEATURED_TEMPLATES[3], {});
    // Let the first creation finish (its finally clears the busy flag) before the second click.
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
    enter(root, 'select', 'p');
    tiles[0].click();
    await vi.waitFor(() => expect(templateService.create).toHaveBeenCalledTimes(2));
    expect(templateService.create).toHaveBeenLastCalledWith(FEATURED_TEMPLATES[0], {
      childProfileId: 'p',
    });
    expect(repo.create).not.toHaveBeenCalled();
  });

  it('shows an error and stays on the page when a template board cannot be created', async () => {
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    templateService.create.mockRejectedValue(new Error('full'));
    root.querySelector<HTMLButtonElement>('.template-tile')!.click();
    await vi.waitFor(() => expect(templateService.create).toHaveBeenCalled());
    await fixture.whenStable();
    expect(root.querySelector('[role=alert]')!.textContent).toContain('Не вдалося створити');
    expect(navigate).not.toHaveBeenCalled();
  });

  it('keeps the timer out of the page header and the board file action below it', () => {
    expect(root.querySelector('.page-head a[href="/timer"]')).toBeNull();
    const open = root.querySelector<HTMLButtonElement>('.open-file button')!;
    expect(open.textContent!.trim()).toBe('Відкрити файл дошки');
    expect(root.querySelector('.page-head button')).toBeNull();
    expect(root.querySelector('.open-file input[type=file]')).not.toBeNull();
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

  it('finds words in any order in the title, the cards and the child’s name, and says why', async () => {
    const extra = (id: string, title: string, label?: string): Board => ({
      ...board,
      id,
      title,
      childProfileId: 's',
      items: [{ symbolId: null, done: false, ...(label ? { label } : {}) }],
    });
    boards.next([board, extra('two', 'Дошка 2'), extra('twelve', 'Дошка 12', 'М’яч')]);
    const search = async (query: string) => {
      enter(root, 'input[type=search]', query);
      await fixture.whenStable();
      return [...root.querySelectorAll('article')].map((a) => a.getAttribute('aria-label'));
    };
    expect(await search('соня 2')).toEqual(['Дошка 2']);
    expect(root.querySelector('.found')!.textContent).toBe('Знайдено дошок: 1');
    expect(root.textContent).not.toContain('На картках');
    expect(await search('соня дошка')).toEqual(['Дошка 2', 'Дошка 12']);
    expect(await search("м'яч Соня")).toEqual(['Дошка 12']);
    expect(root.textContent).toContain('На картках: М’яч');
    // The word of a picture without a caption of its own.
    expect(await search('ранок зуби')).toEqual(['Мій ранок']);
    expect(root.textContent).toContain('На картках: чистити зуби');
    expect(await search('ранок соня')).toEqual([]);
    // Said aloud too: the heading of the empty list is not in a live region.
    expect(root.querySelector('.found')!.textContent).toBe('Серед ваших дошок збігів немає.');
    // Another child's board has the word: only the filter hides it.
    enter(root, 'select', 's');
    expect(await search('ранок')).toEqual([]);
    expect(root.querySelector('.found')!.textContent).toBe(
      'За вибраними фільтрами ваших дошок не знайдено.',
    );
    enter(root, 'select', '');
    expect(await search('')).toHaveLength(3);
    expect(root.querySelector('.found')!.textContent).toBe('');
  });

  describe('a search that finds no own board', () => {
    const links = () =>
      [...root.querySelectorAll<HTMLAnchorElement>('[class=saved] p[role=status] a')].map((a) => [
        a.textContent!.trim(),
        decodeURIComponent(a.getAttribute('href')!),
      ]);
    const found = async (query: string, expected: string[][]) => {
      enter(root, 'input[type=search]', query);
      await vi.waitFor(async () => {
        await fixture.whenStable();
        expect(links(), query).toEqual(expected);
      });
    };

    it('leads to the ready boards, topics and stories, one line for each kind', async () => {
      await found('шкільний тиждень', [['Знайдено 1 готову дошку', '/templates']]);
      await found('не говорить', [
        ['Готова дошка спілкування «Базові слова»', '/talk/ready/core-words'],
        [expect.stringMatching(/^Знайдено \d+ готов.* істор/), '/stories?q=не говорить'],
      ]);
      await found('стоматолога', [
        ['Знайдено 1 готову дошку', '/templates'],
        ['Знайдено 1 готову історію', '/stories?q=стоматолога'],
      ]);
      await found('допоможи', [
        ['Знайдено 1 готову дошку', '/templates'],
        [
          expect.stringMatching(/^Готові дошки спілкування: «Базові слова», «.+», «.+» та ще \d+$/),
          '/talk',
        ],
        [expect.stringMatching(/^Знайдено \d+ готов.* істор/), '/stories?q=допоможи'],
      ]);
      await found('qwertyuiop', []);
      await found('ранок', []);
    });

    it('says where the rest is, quietly and only when no own board was found', async () => {
      const elsewhere = () => root.querySelector('.elsewhere');
      expect(elsewhere()).toBeNull();
      await found('qwertyuiop', []);
      expect(elsewhere()!.closest('[role], [aria-live]')).toBeNull();
      // The names are those of the navigation.
      const label = (path: string) =>
        [...PRIMARY_NAV_ITEMS, ...MORE_NAV_ITEMS].find((item) => item.path === path)!.label;
      const names = [...elsewhere()!.querySelectorAll('a')].map((a) => [
        a.getAttribute('href')!,
        a.textContent!.toLowerCase(),
      ]);
      expect(names.map(([path]) => path)).toEqual(['/timer', '/sets', '/activities']);
      expect(names[0][1]).toBe(label('/timer').toLowerCase());
      expect(label('/sets')).toBe('Набори карток');
      expect(names[1][1]).toBe('набори карток');
      expect(label('/activities')).toBe('Завдання');
      expect(names[2][1]).toBe('«завданнях»');
      await found('ранок', []);
      expect(elsewhere()).toBeNull();
    });

    it('opens the gallery with the search, which is not in the address', async () => {
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
      await found('шкільний тиждень', [['Знайдено 1 готову дошку', '/templates']]);
      root.querySelector<HTMLAnchorElement>('app-ready-boards-link a')!.click();
      expect(navigate.mock.lastCall![1]).toMatchObject({
        state: { listFilters: { query: 'шкільний тиждень' } },
      });
    });
  });

  it('ticks several boards to print, keeps them under another search and forgets a deleted one', async () => {
    const boxes = () => [
      ...root.querySelectorAll<HTMLInputElement>('article input[type=checkbox]'),
    ];
    const status = () => root.querySelector('.print-bar [role=status]')!.textContent;
    expect(root.querySelector('.choose-start')).toBeNull();
    const list = ['Ранок', 'Обід', 'Вечір'].map((title, i) => ({ ...board, title, id: `b${i}` }));
    boards.next(list);
    await fixture.whenStable();
    expect(boxes()).toHaveLength(0);
    expect(status()).toBe('');
    button(root, 'Надрукувати кілька').click();
    await fixture.whenStable();
    expect(document.activeElement === boxes()[0] || !root.isConnected).toBe(true);
    // The cards have no other actions meanwhile.
    expect(root.querySelector('article a')).toBeNull();
    expect(button(root, 'До друку').disabled).toBe(true);
    boxes()[2].click();
    enter(root, 'input[type=search]', 'ранок');
    await fixture.whenStable();
    boxes()[0].click();
    await fixture.whenStable();
    expect(status()).toBe('Вибрано дошок: 2, зараз не показано: 1');
    enter(root, 'input[type=search]', '');
    await fixture.whenStable();
    expect(boxes().map(({ checked }) => checked)).toEqual([true, false, true]);

    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    button(root, 'До друку').click();
    expect(navigate).toHaveBeenCalledWith(['/board/print'], {
      queryParams: { id: ['b0', 'b2'] },
    });
    boards.next(list.slice(1));
    await fixture.whenStable();
    expect(status()).toBe('Вибрано дошок: 1');
    button(root, 'Скасувати').click();
    await fixture.whenStable();
    expect(status()).toBe('');
    expect(root.querySelectorAll('article a')).toHaveLength(6);
  });

  it('offers the kinds of board only when there are many boards of more than one kind', async () => {
    expect(root.querySelector('.type')).toBeNull();
    const many = Array.from({ length: 10 }, (_, i): Board => ({
      ...board,
      id: `b${i}`,
      type: i < 7 ? 'schedule' : 'choice',
    }));
    boards.next(many);
    await fixture.whenStable();
    expect([...root.querySelectorAll('.type option')].map((o) => o.textContent?.trim())).toEqual([
      'Усі',
      'Розклад',
      'Вибір',
    ]);
    enter(root, '.type select', 'choice');
    await fixture.whenStable();
    expect(root.querySelectorAll('article')).toHaveLength(3);
    // In use, it stays when a delete brings the number down.
    boards.next(many.slice(1));
    await fixture.whenStable();
    expect(root.querySelectorAll('article')).toHaveLength(3);
  });

  it('acquires at most four pictures and releases each one on teardown', () => {
    expect(
      Array.from(root.querySelectorAll<HTMLImageElement>('article img'), (image) => image.src),
    ).toEqual(['blob:a', 'blob:b', 'blob:c', 'blob:d']);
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
    expect(repo.duplicateForEach).not.toHaveBeenCalled();
    const choices = [...root.querySelectorAll('app-copy-for-dialog .choices button')];
    expect(choices.map((choice) => choice.textContent!.trim())).toEqual([
      'Соня',
      'Лев (ще одна копія)',
      'Без профілю',
    ]);
    await click('Соня');
    expect(repo.duplicateForEach).toHaveBeenCalledWith('one', ['s']);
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

  describe('opening a board file', () => {
    const file = new File(['{}'], 'дошка.vsboard.json', { type: 'application/json' });
    const dropEvent = (files: File[]) => {
      const event = new Event('drop', { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'dataTransfer', { value: { files, types: ['Files'] } });
      return event;
    };

    it('hands a valid file over to the import page', async () => {
      const share = TestBed.inject(BoardShareService);
      const payload = { app: 'visual-supports-ua-board' } as SharePayload;
      vi.spyOn(share, 'readFile').mockResolvedValue(payload);
      const handOver = vi.spyOn(share, 'handOver');
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      const input = root.querySelector<HTMLInputElement>('input[type="file"]')!;
      expect(input.hidden).toBe(true);
      Object.defineProperty(input, 'files', { value: [file] });
      input.dispatchEvent(new Event('change'));
      await fixture.whenStable();
      expect(handOver).toHaveBeenCalledWith(payload);
      expect(navigate).toHaveBeenCalledWith(['/import']);
    });

    it('says what is wrong with a file that is not a board, and stays on the page', async () => {
      const share = TestBed.inject(BoardShareService);
      vi.spyOn(share, 'readFile').mockRejectedValue(new ShareError('format'));
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      document.dispatchEvent(dropEvent([file]));
      await fixture.whenStable();
      expect(root.querySelector('[role="alert"]')?.textContent).toContain('Це не файл');
      expect(navigate).not.toHaveBeenCalled();
    });

    it('keeps the drop hint while the pointer crosses child elements', async () => {
      const fire = (type: string) => {
        const event = new Event(type, { bubbles: true, cancelable: true });
        Object.defineProperty(event, 'dataTransfer', { value: { files: [], types: ['Files'] } });
        document.dispatchEvent(event);
      };
      const hint = async () => {
        await fixture.whenStable();
        return root.querySelector('.drop') !== null;
      };
      fire('dragenter');
      fire('dragover');
      expect(await hint()).toBe(true);
      fire('dragenter');
      fire('dragleave');
      fire('dragover');
      expect(await hint()).toBe(true);
      fire('dragleave');
      expect(await hint()).toBe(false);
    });

    it('shows a drop hint while a file is dragged over the page', async () => {
      const over = new Event('dragover', { bubbles: true, cancelable: true });
      Object.defineProperty(over, 'dataTransfer', { value: { files: [], types: ['Files'] } });
      document.dispatchEvent(over);
      await fixture.whenStable();
      expect(over.defaultPrevented).toBe(true);
      expect(root.querySelector('.drop')?.textContent).toContain('Відпустіть файл');
      document.dispatchEvent(new Event('dragleave'));
      await fixture.whenStable();
      expect(root.querySelector('.drop')).toBeNull();
      // Text dragged over the page is none of our business.
      const text = new Event('dragover', { bubbles: true, cancelable: true });
      Object.defineProperty(text, 'dataTransfer', { value: { files: [], types: ['text/plain'] } });
      document.dispatchEvent(text);
      expect(text.defaultPrevented).toBe(false);
    });
  });

  describe('first-visit welcome hero', () => {
    /** The page of a new teacher: it has had no boards since it was opened. */
    const openWithoutBoards = async () => {
      fixture.destroy();
      boards.next([]);
      fixture = TestBed.createComponent(Library);
      root = fixture.nativeElement;
      await fixture.whenStable();
    };

    it('shows only when there are no saved boards and not dismissed, and hides when a board exists', async () => {
      expect(root.querySelector('app-welcome-hero')).toBeNull();

      await openWithoutBoards();

      const hero = root.querySelector('app-welcome-hero');
      expect(hero).not.toBeNull();
      expect(hero?.classList.contains('no-print')).toBe(true);
      expect(hero?.querySelector('app-template-illustration')).toBeNull();
      expect(hero?.textContent).toContain('Створити дошку');
      expect(hero?.querySelector('a[href="/templates"]')?.textContent).toContain(
        'Взяти готовий шаблон',
      );
      expect(hero?.querySelector('a[href="/sets"]')?.textContent).toContain('Надрукувати картки');
      expect(hero?.textContent).toContain(
        'Усе зберігається лише у вашому браузері — без реєстрації',
      );
      expect(hero?.querySelector('a[href="/settings#backup"]')).not.toBeNull();

      boards.next([board]);
      await fixture.whenStable();
      expect(root.querySelector('app-welcome-hero')).toBeNull();

      // The last board is deleted: the banner would push the offer to bring it back out of sight.
      boards.next([]);
      await fixture.whenStable();
      expect(root.querySelector('app-welcome-hero')).toBeNull();
    });

    it('holds the page back until the boards are read, so the banner cannot push painted tiles down', async () => {
      const original = repo.boards;
      const later = new Subject<Board[]>();
      repo.boards = later as unknown as BehaviorSubject<Board[]>;
      const slow = TestBed.createComponent(Library);
      const el = slow.nativeElement as HTMLElement;
      await slow.whenStable();
      expect(el.querySelector('.pending')).not.toBeNull();
      expect(el.querySelector('section')).toBeNull();

      later.next([]);
      await slow.whenStable();
      expect(el.querySelector('.pending')).toBeNull();
      expect(el.querySelector('app-welcome-hero')).not.toBeNull();
      expect(el.querySelectorAll('section').length).toBeGreaterThan(1);

      // Once the welcome has been dismissed nothing can appear above the tiles: no waiting.
      localStorage.setItem('vs-ua-welcome-dismissed', '1');
      repo.boards = new Subject() as unknown as BehaviorSubject<Board[]>;
      const dismissed = TestBed.createComponent(Library);
      await dismissed.whenStable();
      expect((dismissed.nativeElement as HTMLElement).querySelector('.pending')).toBeNull();
      expect((dismissed.nativeElement as HTMLElement).querySelector('section')).not.toBeNull();
      repo.boards = original;
    });

    it('hides the welcome on dismiss and persists dismissal across component reloads', async () => {
      await openWithoutBoards();
      expect(root.querySelector('app-welcome-hero')).not.toBeNull();

      const dismissBtn = root.querySelector<HTMLButtonElement>(
        'app-welcome-hero button[aria-label="Сховати привітання"]',
      );
      expect(dismissBtn).not.toBeNull();
      dismissBtn!.click();
      await fixture.whenStable();

      expect(root.querySelector('app-welcome-hero')).toBeNull();
      expect(localStorage.getItem('vs-ua-welcome-dismissed')).toBe('1');

      const reloaded = TestBed.createComponent(Library);
      await reloaded.whenStable();
      expect((reloaded.nativeElement as HTMLElement).querySelector('app-welcome-hero')).toBeNull();
    });

    it('keeps welcome dismissed for the session when localStorage throws', async () => {
      const getSpy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
        throw new Error('blocked');
      });
      const setSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('blocked');
      });
      try {
        await openWithoutBoards();
        const dismissBtn = root.querySelector<HTMLButtonElement>(
          'app-welcome-hero button[aria-label="Сховати привітання"]',
        );
        expect(dismissBtn).not.toBeNull();
        dismissBtn!.click();
        await fixture.whenStable();
        expect(root.querySelector('app-welcome-hero')).toBeNull();

        fixture.destroy();
        const returned = TestBed.createComponent(Library);
        await returned.whenStable();
        expect(
          (returned.nativeElement as HTMLElement).querySelector('app-welcome-hero'),
        ).toBeNull();
      } finally {
        getSpy.mockRestore();
        setSpy.mockRestore();
      }
    });

    it('suppresses the welcome hero and empty-library state when loading boards fails', async () => {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          provideRouter([]),
          {
            provide: BoardRepository,
            useValue: {
              ...repo,
              boards: throwError(() => new Error('IndexedDB blocked')),
            },
          },
          {
            provide: ChildProfileRepository,
            useValue: { profiles: of([]) },
          },
          { provide: SymbolLibraryService, useValue: symbols },
          { provide: BoardTemplateService, useValue: templateService },
        ],
      });

      const failedFixture = TestBed.createComponent(Library);
      await failedFixture.whenStable();
      const el = failedFixture.nativeElement as HTMLElement;

      expect(el.querySelector('[role="alert"]')?.textContent).toContain(
        'Не вдалося відкрити збережені дошки',
      );
      expect(el.querySelector('app-welcome-hero')).toBeNull();
      expect(el.textContent).not.toContain('Тут будуть ваші дошки');
      const readyHeading = el.querySelector('#ready')!;
      const savedHeading = el.querySelector('#saved')!;
      expect(readyHeading.compareDocumentPosition(savedHeading)).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING,
      );
      expect(el.querySelectorAll('.status-note[role="status"]')).toHaveLength(1);
    });

    describe('when storage never answers', () => {
      const setup = (boardsStream: Observable<Board[]>, profilesStream: Observable<unknown[]>) => {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
          providers: [
            provideRouter([]),
            { provide: BoardRepository, useValue: { ...repo, boards: boardsStream } },
            { provide: BackupReminder, useValue: reminder },
            { provide: ChildProfileRepository, useValue: { profiles: profilesStream } },
            { provide: SymbolLibraryService, useValue: symbols },
            { provide: BoardTemplateService, useValue: templateService },
          ],
        });
        const created = TestBed.createComponent(Library);
        created.detectChanges();
        return { created, el: created.nativeElement as HTMLElement };
      };

      beforeEach(() => vi.useFakeTimers());
      afterEach(() => vi.useRealTimers());

      it('shows the storage error and usable controls after the timeout, not the welcome', () => {
        const { created, el } = setup(new Subject<Board[]>(), new Subject<unknown[]>());
        // Still waiting: nothing is decided yet.
        expect(el.querySelector('.pending')).not.toBeNull();
        expect(el.querySelector('.tile')).toBeNull();

        vi.advanceTimersByTime(BOARDS_TIMEOUT_MS);
        created.detectChanges();

        expect(el.querySelector('.pending')).toBeNull();
        expect(el.querySelector('[role="alert"]')?.textContent).toContain(
          'Не вдалося відкрити збережені дошки',
        );
        expect(el.querySelector('app-welcome-hero')).toBeNull();
        expect(el.textContent).not.toContain('Тут будуть ваші дошки');
        expect(el.querySelectorAll('.tile')).toHaveLength(5);
        expect(el.querySelectorAll('.template-tile').length).toBeGreaterThan(0);
      });

      it('falls back to an empty profile list when the profiles stream errors', () => {
        const { created, el } = setup(
          of([board]),
          throwError(() => new Error('IndexedDB blocked')),
        );
        created.detectChanges();
        expect(el.querySelector('select')).toBeNull();
        expect(el.querySelector('article')).not.toBeNull();
        expect(el.querySelectorAll('.tile')).toHaveLength(5);
      });

      it('renders boards normally when they arrive after the timeout', () => {
        const late = new Subject<Board[]>();
        const { created, el } = setup(late, of([]));
        vi.advanceTimersByTime(BOARDS_TIMEOUT_MS);
        created.detectChanges();
        expect(el.querySelector('[role="alert"]')).not.toBeNull();

        late.next([board]);
        created.detectChanges();

        expect(el.querySelector('[role="alert"]')).toBeNull();
        expect(el.querySelectorAll('article')).toHaveLength(1);
        expect(el.querySelector('app-welcome-hero')).toBeNull();
      });

      it('does not report a failure when boards arrive before the timeout', () => {
        const early = new Subject<Board[]>();
        const { created, el } = setup(early, of([]));
        early.next([board]);
        vi.advanceTimersByTime(BOARDS_TIMEOUT_MS * 2);
        created.detectChanges();
        expect(el.querySelector('[role="alert"]')).toBeNull();
        expect(el.querySelectorAll('article')).toHaveLength(1);
      });
    });
  });
});
