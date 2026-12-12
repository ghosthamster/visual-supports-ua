import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { type VocabularyCategory, type VocabularyEntry } from '../../data/vocabulary-uk';
import { ArasaacClient } from '../../core/services/arasaac-client';
import { SEARCH_VOCABULARY } from '../../core/services/symbol-search.service';

export const CATEGORY_LABELS: Record<VocabularyCategory, string> = {
  routine: 'Розпорядок дня',
  hygiene: 'Гігієна',
  body: "Тіло і здоров'я",
  food: 'Їжа та напої',
  clothes: 'Одяг',
  home: 'Дім',
  school: 'Школа',
  play: 'Гра',
  animals: 'Тварини',
  nature: 'Природа',
  transport: 'Транспорт',
  emotions: 'Емоції',
  requests: 'Прохання',
  people: 'Люди',
  places: 'Місця',
  actions: 'Дії',
  rewards: 'Нагороди',
  descriptors: 'Ознаки',
  time: 'Час',
  sport: 'Спорт',
  music: 'Музика',
  holidays: 'Свята',
  toys: 'Іграшки',
};

interface Group {
  category: string;
  label: string;
  entries: VocabularyEntry[];
}

function normalize(text: string): string {
  return text
    .normalize('NFC')
    .toLowerCase()
    .replace(/[’ʼ`‘´]/gu, "'")
    .trim();
}

/** Review page: every dictionary word with its pinned picture, for checking with a teacher. */
@Component({
  selector: 'app-vocabulary-page',
  imports: [RouterLink],
  templateUrl: './vocabulary-page.html',
  styleUrl: './vocabulary-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class VocabularyPage {
  private readonly client = inject(ArasaacClient);
  private readonly vocabulary = inject(SEARCH_VOCABULARY);

  protected readonly filter = signal('');
  protected readonly onlyMissing = signal(false);

  protected readonly total = this.vocabulary.length;
  protected readonly missing = this.vocabulary.filter((entry) => !entry.arasaacId).length;

  protected readonly groups = computed<Group[]>(() => {
    const query = normalize(this.filter());
    const onlyMissing = this.onlyMissing();
    const known = Object.keys(CATEGORY_LABELS);
    const order = [
      ...known,
      ...new Set(this.vocabulary.map((entry) => entry.category).filter((c) => !known.includes(c))),
    ];
    return order
      .map((category) => ({
        category,
        label: CATEGORY_LABELS[category as VocabularyCategory] ?? category,
        entries: this.vocabulary.filter(
          (entry) =>
            entry.category === category &&
            (!onlyMissing || !entry.arasaacId) &&
            (!query ||
              [entry.uk, ...(entry.aliases ?? [])].some((text) => normalize(text).includes(query))),
        ),
      }))
      .filter((group) => group.entries.length);
  });
  protected readonly shown = computed(() =>
    this.groups().reduce((sum, group) => sum + group.entries.length, 0),
  );

  protected imageUrl(id: number): string {
    return this.client.imageUrl(id, { resolution: 300 });
  }

  protected onFilter(event: Event): void {
    this.filter.set((event.target as HTMLInputElement).value);
  }

  protected onOnlyMissing(event: Event): void {
    this.onlyMissing.set((event.target as HTMLInputElement).checked);
  }
}
