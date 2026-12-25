import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { type VocabularyCategory, type VocabularyEntry } from '../../data/vocabulary-uk';
import { keptFilters } from '../../core/list-filters';
import { returnToPlace } from '../../core/return-to-place';
import { ArasaacClient } from '../../core/services/arasaac-client';
import { VocabularyService } from '../../core/services/vocabulary.service';
import { CATEGORY_LABELS } from '../../data/category-labels';
import { shownAliases } from '../../data/vocabulary-search-only';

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
  private readonly dictionary = inject(VocabularyService);
  /** The full dictionary is a lazy chunk: empty until it has loaded. */
  private readonly vocabulary = computed(() => this.dictionary.entries() ?? []);

  protected readonly shownAliases = shownAliases;
  protected readonly filters = keptFilters();
  protected readonly filter = signal(this.filters.kept.query ?? '');
  protected readonly onlyMissing = signal(this.filters.kept.type === 'missing');
  protected readonly loading = computed(() => this.dictionary.entries() === null);
  protected readonly loadFailed = this.dictionary.loadFailed;

  protected readonly total = computed(() => this.vocabulary().length);
  protected readonly missing = computed(
    () => this.vocabulary().filter((entry) => !entry.arasaacId).length,
  );

  constructor() {
    this.filters.follow(() => ({
      query: this.filter(),
      type: this.onlyMissing() ? 'missing' : '',
    }));
    returnToPlace(() => !this.loading());
    void this.dictionary.load().catch(() => undefined);
  }

  protected retry(): void {
    void this.dictionary.load().catch(() => undefined);
  }

  protected readonly groups = computed<Group[]>(() => {
    const vocabulary = this.vocabulary();
    const query = normalize(this.filter());
    const onlyMissing = this.onlyMissing();
    const known = Object.keys(CATEGORY_LABELS);
    const order = [
      ...known,
      ...new Set(vocabulary.map((entry) => entry.category).filter((c) => !known.includes(c))),
    ];
    return order
      .map((category) => ({
        category,
        label: CATEGORY_LABELS[category as VocabularyCategory] ?? category,
        entries: vocabulary.filter(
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
