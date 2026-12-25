import { type ComponentFixture, TestBed } from '@angular/core/testing';
import type { SymbolRecord } from '../../core/models';
import { PhotoService } from '../../core/services/photo.service';
import { SettingsService } from '../../core/services/settings.service';
import { SymbolLibraryService } from '../../core/services/symbol-library.service';
import {
  type SymbolSearchResponse,
  type SymbolSearchResult,
  SymbolSearchService,
} from '../../core/services/symbol-search.service';
import { SEARCH_DEBOUNCE_MS, SymbolPicker } from './symbol-picker';

const water: SymbolSearchResult = {
  arasaacId: 2248,
  labelUk: 'вода',
  matchedBy: 'pinned',
  imageUrl: 'https://static.arasaac.org/pictograms/2248/2248_500.png',
};
const unnamed: SymbolSearchResult = { ...water, arasaacId: 7, labelUk: '', matchedBy: 'en' };

function record(over: Partial<SymbolRecord> = {}): SymbolRecord {
  return {
    id: 'arasaac:2248',
    source: 'arasaac',
    sourceId: '2248',
    labelUk: 'вода',
    keywords: ['вода'],
    attribution: '',
    ...over,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('SymbolPicker', () => {
  const search = vi.fn<SymbolSearchService['search']>();
  const library = {
    get: vi.fn(),
    save: vi.fn(),
    rename: vi.fn(),
    touch: vi.fn(),
    toggleFavourite: vi.fn(),
    recent: vi.fn(),
    favourites: vi.fn(),
    photos: vi.fn(),
    acquireObjectUrl: vi.fn().mockReturnValue('blob:x'),
    releaseObjectUrl: vi.fn(),
  };
  const photos = { add: vi.fn() };
  let fixture: ComponentFixture<SymbolPicker>;
  let el: HTMLElement;
  let picked: SymbolRecord[];
  let createBitmap: ReturnType<typeof vi.fn>;

  async function settle() {
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();
  }
  function type(selector: string, value: string) {
    const input = el.querySelector<HTMLInputElement>(selector)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
  }
  function text(selector: string): string {
    return el.querySelector(selector)?.textContent?.trim() ?? '';
  }
  async function submitConfirm() {
    el.querySelector<HTMLFormElement>('form.confirm')!.dispatchEvent(new Event('submit'));
    await settle();
  }
  async function searchFor(response: SymbolSearchResponse, query = 'вода') {
    search.mockResolvedValue(response);
    type('#picker-query', query);
    await vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS);
    await settle();
  }

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    vi.clearAllMocks();
    library.get.mockResolvedValue(undefined);
    library.recent.mockResolvedValue([]);
    library.favourites.mockResolvedValue([]);
    library.photos.mockResolvedValue([]);
    await TestBed.configureTestingModule({
      providers: [
        { provide: SymbolSearchService, useValue: { search } },
        { provide: SymbolLibraryService, useValue: library },
        { provide: PhotoService, useValue: photos },
        { provide: SettingsService, useValue: { load: async () => ({ skin: 'black' }) } },
      ],
    }).compileComponents();
    createBitmap = vi.fn().mockResolvedValue({ close: vi.fn() });
    vi.stubGlobal('createImageBitmap', createBitmap);
    fixture = TestBed.createComponent(SymbolPicker);
    el = fixture.nativeElement;
    picked = [];
    fixture.componentInstance.picked.subscribe((symbol) => picked.push(symbol));
    fixture.detectChanges();
    void fixture.componentInstance.open();
    await settle();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const picker = () => fixture.componentInstance;
  const dialogEl = () => el.querySelector('dialog')!;
  const tabButton = (index: number) => el.querySelectorAll<HTMLButtonElement>('[role=tab]')[index];
  async function chooseFirstTile() {
    el.querySelector<HTMLButtonElement>('app-symbol-tile button')!.click();
    await settle();
  }
  async function uploadFile(file: File) {
    const input = el.querySelector<HTMLInputElement>('input[type=file]')!;
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    input.dispatchEvent(new Event('change'));
    await settle();
  }
  function keydown(target: Element, key: string) {
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  }

  it('opens as a modal dialog on the search tab with the saved skin applied', async () => {
    expect(el.querySelector('dialog')?.hasAttribute('open')).toBe(true);
    expect(el.querySelector('dialog')?.getAttribute('aria-labelledby')).toBe('picker-title');
    const tabs = [...el.querySelectorAll('[role=tab]')].map((tab) => tab.textContent?.trim());
    expect(tabs).toEqual(['Пошук', 'Нещодавні', 'Улюблені', 'Мої фото']);
    await searchFor({ results: [water], partial: false });
    expect(search).toHaveBeenCalledWith('вода', expect.any(AbortSignal), {
      skin: 'black',
      hair: undefined,
    });
  });

  it('debounces typing by 250 ms and aborts the lookup that is still running', async () => {
    const signals: AbortSignal[] = [];
    search.mockImplementation((_text, signal) => {
      signals.push(signal!);
      return new Promise(() => undefined);
    });
    type('#picker-query', 'в');
    await vi.advanceTimersByTimeAsync(100);
    type('#picker-query', 'во');
    await vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS - 1);
    expect(search).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(search).toHaveBeenCalledOnce();
    expect(search.mock.calls[0][0]).toBe('во');
    expect(signals[0].aborted).toBe(false);

    type('#picker-query', 'вод');
    expect(signals[0].aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS);
    expect(search).toHaveBeenCalledTimes(2);
    expect(search.mock.calls[1][0]).toBe('вод');
  });

  it('says what was found once the teacher pauses, not for every letter', async () => {
    const said: string[] = [];
    const status = el.querySelector('.found[role=status]')!;
    const observer = new MutationObserver(() => {
      const now = status.textContent!.trim();
      if (now) said.push(now);
    });
    observer.observe(status, { childList: true, characterData: true, subtree: true });
    const typed = async (word: string, results: SymbolSearchResult[], pause: number) => {
      search.mockResolvedValueOnce({ results, partial: false });
      type('#picker-query', word);
      await vi.advanceTimersByTimeAsync(pause);
      await settle();
    };
    // Each letter gets its answer before the next one, but no word.
    await typed('в', [water, unnamed], 500);
    await typed('во', [water, unnamed], 500);
    await typed('вода', [water], 1200);
    await typed('вод', [], 1200);
    expect(el.querySelector('.found')).toBe(status);
    expect(said).toEqual(['Знайдено символів: 1', 'Нічого не знайдено']);
    observer.disconnect();
  });

  it('ignores the answer of an aborted lookup', async () => {
    let first!: (value: SymbolSearchResponse) => void;
    search.mockImplementationOnce(() => new Promise((resolve) => (first = resolve)));
    type('#picker-query', 'в');
    await vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS);
    search.mockResolvedValueOnce({ results: [water], partial: false });
    type('#picker-query', 'вода');
    await vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS);
    first({ results: [unnamed], partial: true });
    await settle();
    expect(el.querySelectorAll('app-symbol-tile')).toHaveLength(1);
    expect(text('app-symbol-tile .cap')).toBe('вода');
    expect(el.querySelector('.notice')).toBeNull();
  });

  it('keeps partial results and retries the same query without assuming the device is offline', async () => {
    await searchFor({ results: [water], partial: true });
    expect(text('.notice')).toContain('Не вдалося завантажити всі результати пошуку');
    expect(el.querySelectorAll('app-symbol-tile')).toHaveLength(1);
    search.mockResolvedValueOnce({ results: [water, unnamed], partial: false });
    el.querySelector<HTMLButtonElement>('.notice button')!.click();
    await settle();
    expect(search.mock.calls[1][0]).toBe('вода');
    expect(el.querySelector('.notice')).toBeNull();
    expect(el.querySelectorAll('app-symbol-tile')).toHaveLength(2);
  });

  it('does not claim no matches when the search was incomplete', async () => {
    await searchFor({ results: [], partial: true });
    expect(el.querySelector('.notice button')).not.toBeNull();
    expect(el.querySelector('.empty')).toBeNull();
  });

  it('does not say what was found over another tab', async () => {
    await searchFor({ results: [], partial: false }, 'ффф');
    tabButton(3).click();
    await vi.advanceTimersByTimeAsync(2000);
    fixture.detectChanges();
    expect(text('.found')).toBe('');
  });

  it('shows tips when nothing is found and «без підпису» for a blank label', async () => {
    await searchFor({ results: [], partial: false }, 'ффф');
    expect(text('.empty')).toContain('Нічого не знайдено');
    await searchFor({ results: [unnamed], partial: false }, 'x');
    expect(text('app-symbol-tile .cap')).toBe('без підпису');
    expect(el.querySelector('.empty')).toBeNull();
  });

  it('refuses to add a symbol without a label and saves once one is typed', async () => {
    await searchFor({ results: [unnamed], partial: false });
    el.querySelector<HTMLButtonElement>('app-symbol-tile button')!.click();
    await settle();
    expect(el.querySelector<HTMLInputElement>('#picker-label')?.value).toBe('');
    expect(el.querySelector('#picker-label')?.getAttribute('placeholder')).toContain('підпис');

    await submitConfirm();
    expect(text('[role=alert]')).toBe('Введіть підпис, щоб додати символ.');
    expect(library.save).not.toHaveBeenCalled();
    expect(picked).toEqual([]);

    const saved = record({ id: 'arasaac:7', labelUk: 'питво' });
    library.save.mockResolvedValue(saved);
    type('#picker-label', '  питво ');
    await submitConfirm();
    expect(library.save).toHaveBeenCalledWith(unnamed, 'питво', expect.any(AbortSignal));
    expect(picked).toEqual([saved]);
    expect(el.querySelector('dialog')?.hasAttribute('open')).toBe(false);
  });

  it('keeps the earlier label and star, and favourites on request', async () => {
    library.get.mockResolvedValue(record({ labelUk: 'водичка', favourite: true }));
    await searchFor({ results: [water], partial: false });
    el.querySelector<HTMLButtonElement>('app-symbol-tile button')!.click();
    await settle();
    expect(el.querySelector<HTMLInputElement>('#picker-label')?.value).toBe('водичка');
    expect(el.querySelector('.star')?.getAttribute('aria-pressed')).toBe('true');
    el.querySelector<HTMLButtonElement>('.star')!.click();
    library.save.mockResolvedValue(record({ labelUk: 'водичка', favourite: true }));
    await settle();
    await submitConfirm();
    expect(library.toggleFavourite).toHaveBeenCalledWith('arasaac:2248');
    expect(picked[0].favourite).toBe(false);
  });

  it('shows saved symbols on the other tabs and renames on confirm', async () => {
    library.recent.mockResolvedValue([record()]);
    el.querySelectorAll<HTMLButtonElement>('[role=tab]')[1].click();
    await settle();
    expect(library.recent).toHaveBeenCalled();
    expect(text('app-symbol-tile .cap')).toBe('вода');
    el.querySelector<HTMLButtonElement>('app-symbol-tile button')!.click();
    await settle();
    type('#picker-label', 'пити воду');
    await submitConfirm();
    expect(library.rename).toHaveBeenCalledWith('arasaac:2248', 'пити воду');
    expect(library.touch).toHaveBeenCalledWith('arasaac:2248');
    expect(picked[0].labelUk).toBe('пити воду');
  });

  it('saves an uploaded photo with its label through the photo service', async () => {
    const createObjectURL = vi.fn().mockReturnValue('blob:preview');
    const revokeObjectURL = vi.fn();
    URL.createObjectURL = createObjectURL;
    URL.revokeObjectURL = revokeObjectURL;
    el.querySelectorAll<HTMLButtonElement>('[role=tab]')[3].click();
    await settle();
    expect(text('.privacy')).toBe('Фото зберігається лише на цьому пристрої');
    const inputs = el.querySelectorAll<HTMLInputElement>('input[type=file]');
    expect(inputs).toHaveLength(2);
    expect(inputs[0].accept).toBe('image/*');
    expect(inputs[1].getAttribute('capture')).toBe('environment');

    const file = new File(['x'], 'p.jpg', { type: 'image/jpeg' });
    Object.defineProperty(inputs[0], 'files', { value: [file], configurable: true });
    inputs[0].dispatchEvent(new Event('change'));
    await settle();
    expect(createObjectURL).toHaveBeenCalledWith(file);
    expect(el.querySelector('.big.square img')?.getAttribute('src')).toBe('blob:preview');
    expect(text('.privacy')).toBe('Фото зберігається лише на цьому пристрої');

    await submitConfirm();
    expect(photos.add).not.toHaveBeenCalled();
    const saved = record({ id: 'photo:1', source: 'photo', labelUk: 'дім' });
    photos.add.mockResolvedValue(saved);
    type('#picker-label', 'дім');
    await submitConfirm();
    expect(photos.add).toHaveBeenCalledWith(file, 'дім');
    expect(picked).toEqual([saved]);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:preview');
  });

  it('rejects a file that is not an image', async () => {
    el.querySelectorAll<HTMLButtonElement>('[role=tab]')[3].click();
    await settle();
    const input = el.querySelector<HTMLInputElement>('input[type=file]')!;
    Object.defineProperty(input, 'files', {
      value: [new File(['x'], 'a.pdf')],
      configurable: true,
    });
    input.dispatchEvent(new Event('change'));
    await settle();
    expect(text('[role=alert]')).toBe('Виберіть файл із зображенням.');
    expect(el.querySelector('form.confirm')).toBeNull();
  });

  it('shows a save failure and stays open', async () => {
    await searchFor({ results: [water], partial: false });
    el.querySelector<HTMLButtonElement>('app-symbol-tile button')!.click();
    await settle();
    library.save.mockRejectedValue(new Error('Немає з’єднання з ARASAAC.'));
    await submitConfirm();
    expect(text('[role=alert]')).toBe('Немає з’єднання з ARASAAC.');
    expect(picked).toEqual([]);
    expect(el.querySelector('dialog')?.hasAttribute('open')).toBe(true);
  });

  describe('a save that outlives its dialog', () => {
    async function startSlowSave(favouriteBefore = false) {
      library.get.mockResolvedValue(record({ favourite: favouriteBefore }));
      await searchFor({ results: [water], partial: false });
      await chooseFirstTile();
      el.querySelector<HTMLButtonElement>('.star')!.click();
      await settle();
      const save = deferred<SymbolRecord>();
      library.save.mockReturnValue(save.promise);
      await submitConfirm();
      return save;
    }

    it.each([
      ['Escape', () => dialogEl().dispatchEvent(new Event('cancel', { cancelable: true }))],
      ['Back', () => el.querySelector<HTMLButtonElement>('.actions .btn')!.click()],
    ])('%s cancels a slow download and returns to the results', async (_name, leave) => {
      const save = await startSlowSave();
      expect(text('button[type=submit]')).toBe('Зберігаю…');
      const signal = library.save.mock.lastCall![2] as AbortSignal;
      expect(signal.aborted).toBe(false);
      leave();
      await settle();
      expect(signal.aborted).toBe(true);
      expect(dialogEl().hasAttribute('open')).toBe(true);
      expect(el.querySelectorAll('app-symbol-tile')).toHaveLength(1);

      // The cancelled save says nothing, and the next one works.
      save.reject(new DOMException('cancelled', 'AbortError'));
      await settle();
      expect(el.querySelector('[role=alert]')).toBeNull();
      library.save.mockResolvedValue(record({ favourite: false }));
      await chooseFirstTile();
      await submitConfirm();
      expect(picked).toHaveLength(1);
    });

    it('closes during a slow download', async () => {
      const save = await startSlowSave();
      el.querySelector<HTMLButtonElement>('.top .btn')!.click();
      await settle();
      expect(dialogEl().hasAttribute('open')).toBe(false);
      save.resolve(record());
      await settle();
      expect(picked).toEqual([]);
    });

    it('locks Back, Close and Escape while a photo is being written', async () => {
      tabButton(3).click();
      await settle();
      await uploadFile(new File(['x'], 'a.png', { type: 'image/png' }));
      type('#picker-label', 'дім');
      photos.add.mockReturnValue(deferred<SymbolRecord>().promise);
      await submitConfirm();
      const buttons = [...el.querySelectorAll<HTMLButtonElement>('.top .btn, .actions .btn')];
      expect(buttons.every((button) => button.disabled)).toBe(true);
      const cancel = new Event('cancel', { cancelable: true });
      dialogEl().dispatchEvent(cancel);
      expect(cancel.defaultPrevented).toBe(true);
      expect(el.querySelector('form.confirm')).not.toBeNull();
    });

    it('does not star, emit or close a reopened picker when the old save finishes', async () => {
      const save = await startSlowSave();
      picker().close();
      void picker().open();
      await settle();
      expect(dialogEl().hasAttribute('open')).toBe(true);
      expect(el.querySelector('form.confirm')).toBeNull();

      save.resolve(record({ favourite: false }));
      await settle();
      expect(library.toggleFavourite).not.toHaveBeenCalled();
      expect(picked).toEqual([]);
      expect(dialogEl().hasAttribute('open')).toBe(true);
      expect(el.querySelector('#picker-query')).not.toBeNull();
    });

    it('stops before the star toggle once the dialog was closed during the download', async () => {
      library.get.mockResolvedValue(record({ favourite: false }));
      await searchFor({ results: [water], partial: false });
      await chooseFirstTile();
      el.querySelector<HTMLButtonElement>('.star')!.click();
      const toggle = deferred<void>();
      library.save.mockResolvedValue(record({ favourite: false }));
      library.toggleFavourite.mockReturnValue(toggle.promise);
      await submitConfirm();
      expect(library.toggleFavourite).toHaveBeenCalledOnce();
      picker().close();
      void picker().open();
      await settle();
      toggle.resolve();
      await settle();
      expect(picked).toEqual([]);
      expect(dialogEl().hasAttribute('open')).toBe(true);
    });

    it('keeps the star the teacher saw when the form changes while saving', async () => {
      const save = await startSlowSave(false);
      save.resolve(record({ favourite: false }));
      await settle();
      expect(library.toggleFavourite).toHaveBeenCalledWith('arasaac:2248');
      expect(picked[0].favourite).toBe(true);
    });

    it('lets a delayed close event from the old session leave a reopened picker alone', async () => {
      await searchFor({ results: [water], partial: false });
      const closed = vi.fn();
      picker().closed.subscribe(closed);
      picker().close();
      expect(closed).toHaveBeenCalledOnce();
      void picker().open();
      await settle();
      await searchFor({ results: [water], partial: false });
      // The browser's `close` task for the first session fires only now.
      await vi.advanceTimersByTimeAsync(10);
      fixture.detectChanges();
      expect(dialogEl().hasAttribute('open')).toBe(true);
      expect(el.querySelectorAll('app-symbol-tile')).toHaveLength(1);
      expect(closed).toHaveBeenCalledOnce();
    });
  });

  describe('a lookup that returns late', () => {
    it('does not replace a photo chosen while the earlier result was still loading', async () => {
      const lookup = deferred<SymbolRecord | undefined>();
      library.get.mockReturnValue(lookup.promise);
      const revoke = vi.fn();
      URL.createObjectURL = vi.fn().mockReturnValue('blob:photo');
      URL.revokeObjectURL = revoke;
      await searchFor({ results: [water], partial: false });
      await chooseFirstTile();

      tabButton(3).click();
      await settle();
      await uploadFile(new File(['x'], 'p.jpg', { type: 'image/jpeg' }));
      expect(el.querySelector('.big.square img')?.getAttribute('src')).toBe('blob:photo');

      lookup.resolve(record());
      await settle();
      expect(el.querySelector('.big.square img')?.getAttribute('src')).toBe('blob:photo');
      expect(revoke).not.toHaveBeenCalled();
      expect(el.querySelector<HTMLInputElement>('#picker-label')?.value).toBe('');
    });

    it('does not open the confirm step after a tab change or a close', async () => {
      const lookup = deferred<SymbolRecord | undefined>();
      library.get.mockReturnValue(lookup.promise);
      await searchFor({ results: [water], partial: false });
      await chooseFirstTile();
      tabButton(2).click();
      await settle();
      lookup.resolve(undefined);
      await settle();
      expect(el.querySelector('form.confirm')).toBeNull();

      const second = deferred<SymbolRecord | undefined>();
      library.get.mockReturnValue(second.promise);
      tabButton(0).click();
      await settle();
      await searchFor({ results: [water], partial: false });
      await chooseFirstTile();
      picker().close();
      second.resolve(undefined);
      await settle();
      expect(el.querySelector('form.confirm')).toBeNull();
    });

    it('does not show a late Photos error on the Search tab', async () => {
      const load = deferred<SymbolRecord[]>();
      library.photos.mockReturnValue(load.promise);
      tabButton(3).click();
      await settle();
      tabButton(0).click();
      await settle();
      load.reject(new Error('Не вдалося прочитати фото.'));
      await settle();
      expect(el.querySelector('[role=alert]')).toBeNull();
    });
  });

  describe('search tiles while a new search is pending', () => {
    it('removes the old tiles as soon as the query changes', async () => {
      await searchFor({ results: [water], partial: true });
      expect(el.querySelectorAll('app-symbol-tile')).toHaveLength(1);
      search.mockReturnValue(new Promise(() => undefined));
      type('#picker-query', 'вода й');
      fixture.detectChanges();
      expect(el.querySelectorAll('app-symbol-tile')).toHaveLength(0);
      expect(el.querySelector('.notice')).toBeNull();
      expect(text('.hint')).toBe('Шукаємо…');
    });

    it('removes them when the skin or hair colour changes', async () => {
      await searchFor({ results: [water], partial: false });
      search.mockReturnValue(new Promise(() => undefined));
      const select = el.querySelector<HTMLSelectElement>('.looks select')!;
      select.value = 'white';
      select.dispatchEvent(new Event('change'));
      fixture.detectChanges();
      expect(el.querySelectorAll('app-symbol-tile')).toHaveLength(0);
      expect(text('.hint')).toBe('Шукаємо…');
    });
  });

  describe('keyboard and focus', () => {
    it('keeps focus on the tab list when arrowing left from «Нещодавні»', async () => {
      tabButton(1).click();
      await settle();
      tabButton(1).focus();
      keydown(tabButton(1), 'ArrowLeft');
      await settle();
      expect(document.activeElement?.id).toBe('picker-tab-search');
      expect(tabButton(0).getAttribute('aria-selected')).toBe('true');
      expect(tabButton(0).tabIndex).toBe(0);
      expect(tabButton(1).tabIndex).toBe(-1);
    });

    it('moves between tabs with the arrows, Home and End', async () => {
      tabButton(0).focus();
      keydown(tabButton(0), 'ArrowLeft');
      await settle();
      expect(document.activeElement?.id).toBe('picker-tab-photos');
      keydown(tabButton(3), 'Home');
      await settle();
      expect(document.activeElement?.id).toBe('picker-tab-search');
      keydown(tabButton(0), 'End');
      await settle();
      expect(document.activeElement?.id).toBe('picker-tab-photos');
      keydown(tabButton(3), 'ArrowRight');
      await settle();
      expect(document.activeElement?.id).toBe('picker-tab-search');
    });

    it('returns focus to the chosen tile after Back', async () => {
      const second: SymbolSearchResult = { ...water, arasaacId: 5, labelUk: 'сік' };
      await searchFor({ results: [water, second], partial: false });
      el.querySelectorAll<HTMLButtonElement>('app-symbol-tile button')[1].click();
      await settle();
      el.querySelector<HTMLButtonElement>('.actions .btn:not(.primary)')!.click();
      await settle();
      const tiles = el.querySelectorAll<HTMLButtonElement>('app-symbol-tile button');
      expect(document.activeElement).toBe(tiles[1]);
    });

    it('puts focus back on the chosen saved symbol when Escape steps back', async () => {
      library.recent.mockResolvedValue([record(), record({ id: 'arasaac:3', labelUk: 'сік' })]);
      tabButton(1).click();
      await settle();
      el.querySelectorAll<HTMLButtonElement>('app-symbol-tile button')[1].click();
      await settle();
      // Escape steps back like the Назад button does.
      dialogEl().dispatchEvent(new Event('cancel', { cancelable: true }));
      await settle();
      const tiles = el.querySelectorAll<HTMLButtonElement>('app-symbol-tile button');
      expect(document.activeElement).toBe(tiles[1]);
    });

    it('falls back to the first tile when the chosen one is no longer listed', async () => {
      library.recent.mockResolvedValue([record(), record({ id: 'arasaac:3', labelUk: 'сік' })]);
      tabButton(1).click();
      await settle();
      el.querySelectorAll<HTMLButtonElement>('app-symbol-tile button')[1].click();
      await settle();
      picker()['records'].set([record()]);
      el.querySelector<HTMLButtonElement>('.actions .btn:not(.primary)')!.click();
      await settle();
      expect(document.activeElement).toBe(el.querySelector('app-symbol-tile button'));
    });
  });

  describe('photo checks', () => {
    beforeEach(async () => {
      URL.createObjectURL = vi.fn().mockReturnValue('blob:photo');
      URL.revokeObjectURL = vi.fn();
      tabButton(3).click();
      await settle();
    });

    it('opens the confirm step once the photo decodes, using a reduced decode', async () => {
      const file = new File(['x'], 'p.jpg', { type: 'image/jpeg' });
      await uploadFile(file);
      expect(createBitmap).toHaveBeenCalledWith(
        file,
        expect.objectContaining({
          resizeWidth: expect.any(Number),
          resizeQuality: 'high',
          imageOrientation: 'from-image',
        }),
      );
      expect(el.querySelector('form.confirm')).not.toBeNull();
    });

    it('refuses a photo the browser cannot open, before the confirm step', async () => {
      createBitmap.mockRejectedValue(new Error('decode'));
      await uploadFile(new File(['x'], 'p.webp', { type: 'image/webp' }));
      expect(text('[role=alert]')).toBe('Цей формат не підтримується. Оберіть фото JPEG або PNG.');
      expect(el.querySelector('form.confirm')).toBeNull();
      expect(URL.createObjectURL).not.toHaveBeenCalled();
    });

    it('explains HEIC photos from an iPhone', async () => {
      createBitmap.mockRejectedValue(new Error('decode'));
      await uploadFile(new File(['x'], 'IMG_1.HEIC', { type: '' }));
      expect(text('[role=alert]')).toBe(
        'Цей формат не підтримується. Оберіть фото JPEG або PNG. ' +
          'Фото з iPhone (HEIC) — збережіть як JPEG.',
      );
    });

    it('refuses photos over 20 MB without decoding them', async () => {
      const big = new File(['x'], 'big.jpg', { type: 'image/jpeg' });
      Object.defineProperty(big, 'size', { value: 21 * 1024 * 1024 });
      await uploadFile(big);
      expect(text('[role=alert]')).toBe('Фото завелике (понад 20 МБ). Оберіть менше фото.');
      expect(createBitmap).not.toHaveBeenCalled();
      expect(el.querySelector('form.confirm')).toBeNull();
    });

    it('blocks saving a photo whose preview cannot be shown', async () => {
      await uploadFile(new File(['x'], 'p.jpg', { type: 'image/jpeg' }));
      el.querySelector('.big img')!.dispatchEvent(new Event('error'));
      await settle();
      expect(text('[role=alert]')).toContain('Не вдалося показати це фото');
      expect(el.querySelector<HTMLButtonElement>('button[type=submit]')!.disabled).toBe(true);
      type('#picker-label', 'дім');
      await submitConfirm();
      expect(photos.add).not.toHaveBeenCalled();
    });

    it('drops a check that finishes after the teacher switched tabs', async () => {
      const decode = deferred<{ close(): void }>();
      createBitmap.mockReturnValue(decode.promise);
      await uploadFile(new File(['x'], 'p.jpg', { type: 'image/jpeg' }));
      expect(text('.hint')).toBe('Перевіряємо фото…');
      tabButton(2).click();
      await settle();
      decode.resolve({ close: vi.fn() });
      await settle();
      expect(el.querySelector('form.confirm')).toBeNull();
    });
  });
});
