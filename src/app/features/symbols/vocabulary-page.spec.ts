import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { VocabularyCategory, VocabularyEntry } from '../../data/vocabulary-uk';
import { SEARCH_VOCABULARY } from '../../core/services/symbol-search.service';
import { CATEGORY_LABELS } from '../../data/category-labels';
import { VocabularyPage } from './vocabulary-page';

const categories = Object.keys(CATEGORY_LABELS) as VocabularyCategory[];
const entries: VocabularyEntry[] = [
  ...categories.map((category, index) => ({
    uk: 'слово ' + category,
    en: ['word'],
    arasaacId: 100 + index,
    category,
  })),
  {
    uk: 'мити руки',
    aliases: ['помити руки', 'мию руки'],
    en: ['wash'],
    arasaacId: 2,
    category: 'hygiene',
  },
  { uk: 'без картинки', en: ['none'], category: 'school' },
];

describe('VocabularyPage', () => {
  async function render() {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: SEARCH_VOCABULARY, useValue: entries }],
    });
    const fixture = TestBed.createComponent(VocabularyPage);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const filter = async (value: string) => {
      const input = el.querySelector<HTMLInputElement>('#vocab-filter')!;
      input.value = value;
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };
    return { fixture, el, filter };
  }

  it('renders every category with its Ukrainian name and every word', async () => {
    const { el } = await render();
    const headings = [...el.querySelectorAll('h2')].map((h) =>
      h.textContent?.replace(/\s+/g, ' ').trim(),
    );
    expect(headings).toHaveLength(categories.length);
    for (const category of categories) {
      expect(headings.some((text) => text?.startsWith(CATEGORY_LABELS[category]))).toBe(true);
    }
    expect(el.querySelector('[data-category=hygiene]')?.textContent).toContain('Гігієна');
    expect(el.querySelectorAll('.tile')).toHaveLength(entries.length);
    expect(el.querySelector('.count')?.textContent).toContain(
      `${entries.length} з ${entries.length}`,
    );
  });

  it('shows the lazy 300 px picture, aliases, and flags words without a pictogram', async () => {
    const { el } = await render();
    const tiles = [...el.querySelectorAll<HTMLElement>('.tile')];
    const wash = tiles.find((tile) => tile.querySelector('.uk')?.textContent === 'мити руки')!;
    const img = wash.querySelector('img')!;
    expect(img.getAttribute('src')).toBe('https://static.arasaac.org/pictograms/2/2_300.png');
    expect(img.getAttribute('loading')).toBe('lazy');
    expect(wash.querySelector('.aliases')?.textContent).toContain('помити руки, мию руки');

    const missing = tiles.find(
      (tile) => tile.querySelector('.uk')?.textContent === 'без картинки',
    )!;
    expect(missing.querySelector('img')).toBeNull();
    expect(missing.classList).toContain('missing');
    expect(missing.querySelector('.none')?.textContent).toBe('немає піктограми');
  });

  it('filters by word or alias and can show only words without a pictogram', async () => {
    const { el, filter, fixture } = await render();
    await filter('Мию');
    expect(el.querySelectorAll('.tile')).toHaveLength(1);
    expect(el.querySelectorAll('h2')).toHaveLength(1);
    await filter('zzz');
    expect(el.querySelector('.empty')?.textContent).toContain('Нічого не знайдено');
    await filter('');
    const box = el.querySelector<HTMLInputElement>('input[type=checkbox]')!;
    box.checked = true;
    box.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(el.querySelectorAll('.tile')).toHaveLength(1);
    expect(el.querySelector('.tile .none')).not.toBeNull();
  });
});
