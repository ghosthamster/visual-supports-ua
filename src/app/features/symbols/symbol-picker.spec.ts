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
  });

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

  it('shows the offline notice when the search is partial', async () => {
    await searchFor({ results: [water], partial: true });
    expect(text('.notice')).toBe('Немає з’єднання — показано лише збережені слова');
    expect(el.querySelectorAll('app-symbol-tile')).toHaveLength(1);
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
    expect(library.save).toHaveBeenCalledWith(unnamed, 'питво');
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
});
