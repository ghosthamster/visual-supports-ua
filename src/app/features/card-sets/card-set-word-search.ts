import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { HideBrokenPicture } from '../../core/hide-broken-picture';
import { VocabularyService } from '../../core/services/vocabulary.service';
import { shownAliases } from '../../data/vocabulary-search-only';
import type { VocabularyEntry } from '../../data/vocabulary-uk';
import {
  arasaacImageUrl,
  CardSetItem,
  normalizeUkSearch,
  searchVocabularyForCards,
} from './card-sets.data';

interface SearchResultView {
  readonly entry: VocabularyEntry;
  readonly imageUrl: string;
  readonly matchedAlias: string | null;
  readonly existingState: 'none' | 'enabled' | 'disabled';
}

@Component({
  selector: 'app-card-set-word-search',
  imports: [HideBrokenPicture],
  template: `
    <section class="search-panel" aria-labelledby="add-word-heading">
      <div>
        <h2 id="add-word-heading" class="section-title">Додати слово зі словника</h2>
        <p class="section-hint">
          Шукайте українською за назвою або синонімом (наприклад: «вода», «обійми», «сирена»).
        </p>
      </div>

      <div class="search-input-wrap">
        <svg
          class="search-icon"
          viewBox="0 0 24 24"
          width="22"
          height="22"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
          focusable="false"
        >
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
        <input
          type="search"
          class="vs-control search-input"
          placeholder="Введіть слово, щоб додати картку…"
          aria-label="Пошук слова у словнику, щоб додати до набору"
          [value]="query()"
          (focus)="loadDictionary()"
          (input)="onInput($event)"
        />
        @if (query().trim()) {
          <button
            type="button"
            class="search-clear-btn"
            aria-label="Очистити пошук"
            (click)="query.set('')"
          >
            ✕
          </button>
        }
      </div>

      @if (query().trim()) {
        @if (loadingDictionary()) {
          <p class="search-empty" role="status">
            @if (dictionary.loadFailed()) {
              Не вдалося завантажити словник.
              <button type="button" class="retry-btn" (click)="loadDictionary()">
                Спробувати ще раз
              </button>
            } @else {
              Завантажуємо словник…
            }
          </p>
        } @else if (results().length > 0) {
          <ul class="search-results" aria-label="Результати пошуку у словнику">
            @for (res of results(); track res.entry.uk) {
              <li>
                <button
                  type="button"
                  class="search-result-btn"
                  [class.is-already-in]="res.existingState === 'enabled'"
                  [attr.aria-label]="
                    res.existingState === 'enabled'
                      ? res.entry.uk + ' — вже в наборі'
                      : res.existingState === 'disabled'
                        ? 'Увімкнути картку ' + res.entry.uk
                        : 'Додати картку ' + res.entry.uk
                  "
                  (click)="selectEntry(res.entry)"
                >
                  <span class="result-thumb">
                    <img
                      crossorigin="anonymous"
                      loading="lazy"
                      [src]="res.imageUrl"
                      [alt]="''"
                      appHideBroken
                    />
                  </span>
                  <span class="result-copy">
                    <span class="result-word">{{ res.entry.uk }}</span>
                    @if (res.matchedAlias) {
                      <span class="result-alias">синонім: {{ res.matchedAlias }}</span>
                    }
                  </span>
                  <span class="result-action">
                    @switch (res.existingState) {
                      @case ('enabled') {
                        У наборі
                      }
                      @case ('disabled') {
                        Увімкнути
                      }
                      @default {
                        + Додати
                      }
                    }
                  </span>
                </button>
              </li>
            }
          </ul>
        } @else {
          <p class="search-empty" role="status">
            За запитом «{{ query().trim() }}» нічого не знайдено.
          </p>
        }
      }

      @if (statusMessage()) {
        <p class="status-banner" role="status" aria-live="polite">{{ statusMessage() }}</p>
      }
    </section>
  `,
  styles: `
    .search-panel {
      display: grid;
      gap: var(--space-4);
      padding: var(--space-5);
      background: var(--color-surface);
      border: var(--border-width-card) solid var(--color-card-border);
      border-radius: var(--radius-xl);
      box-shadow: var(--shadow-sm);
    }

    .section-title {
      margin: 0;
      font-size: var(--text-xl);
      font-weight: var(--weight-extrabold);
    }

    .section-hint {
      margin: var(--space-1) 0 0;
      font-size: var(--text-sm);
      color: var(--color-text-muted);
    }

    .search-input-wrap {
      position: relative;
      display: flex;
      align-items: center;
    }

    .search-icon {
      position: absolute;
      left: var(--space-4);
      color: var(--color-text-muted);
      pointer-events: none;
    }

    .search-input {
      width: 100%;
      padding-left: calc(var(--space-4) + 28px);
      padding-right: calc(var(--touch-target-min) + var(--space-2));
    }

    .search-clear-btn {
      position: absolute;
      right: 4px;
      width: 3rem;
      height: 3rem;
      border: 0;
      border-radius: var(--radius-md);
      background: transparent;
      color: var(--color-text-muted);
      font-weight: var(--weight-bold);
      cursor: pointer;

      &:hover {
        background: var(--color-surface-raised);
        color: var(--color-text);
      }
    }

    .search-results {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(min(17rem, 100%), 1fr));
      gap: var(--space-2);
    }

    .search-result-btn {
      width: 100%;
      min-height: var(--touch-target-min);
      display: flex;
      align-items: center;
      gap: var(--space-3);
      padding: var(--space-2) var(--space-3);
      border: var(--border-width) solid var(--color-border-strong);
      border-radius: var(--radius-md);
      background: var(--color-card-bg);
      color: var(--color-text);
      text-align: left;
      cursor: pointer;

      &:hover {
        border-color: var(--color-primary);
      }

      &.is-already-in {
        background: var(--color-surface-raised);
      }
    }

    .result-thumb {
      width: 3rem;
      height: 3rem;
      flex-shrink: 0;
      display: grid;
      place-items: center;
      padding: 4px;
      background: var(--color-pictogram-bg);
      border: var(--border-width) solid var(--color-border);
      border-radius: var(--radius-sm);

      img {
        width: 100%;
        height: 100%;
        object-fit: contain;
      }
    }

    .result-copy {
      flex: 1;
      min-width: 0;
      display: grid;
    }

    .result-word {
      font-weight: var(--weight-bold);
      overflow-wrap: anywhere;
    }

    .result-alias {
      font-size: 0.8125rem;
      color: var(--color-text-muted);
    }

    .result-action {
      font-size: var(--text-sm);
      font-weight: var(--weight-bold);
      color: var(--color-primary);
      white-space: nowrap;
    }

    .retry-btn {
      margin-inline-start: var(--space-2);
      padding: 0;
      border: 0;
      background: none;
      color: inherit;
      font: inherit;
      text-decoration: underline;
      cursor: pointer;
    }

    .search-empty,
    .status-banner {
      margin: 0;
      padding: var(--space-3) var(--space-4);
      border-radius: var(--radius-md);
      background: var(--color-surface-raised);
      font-size: var(--text-sm);
      font-weight: var(--weight-semibold);
    }

    @media (max-width: 639.98px) {
      .search-panel {
        padding: var(--space-4);
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CardSetWordSearch {
  readonly existingCards = input.required<readonly CardSetItem[]>();
  readonly statusMessage = input<string>('');
  readonly wordSelect = output<VocabularyEntry>();

  protected readonly query = signal('');
  protected readonly dictionary = inject(VocabularyService);
  /** The dictionary is a lazy chunk: it starts loading when the search box gets focus. */
  protected readonly loadingDictionary = computed(() => this.dictionary.entries() === null);

  protected loadDictionary(): void {
    void this.dictionary.load().catch(() => undefined);
  }

  protected readonly results = computed<SearchResultView[]>(() => {
    const raw = this.query();
    const vocabulary = this.dictionary.entries();
    const normalized = normalizeUkSearch(raw);
    if (!normalized || !vocabulary) {
      return [];
    }
    const existingByWord = new Map(this.existingCards().map((card) => [card.word, card]));
    return searchVocabularyForCards(raw, vocabulary).map((entry) => {
      const ukMatches = normalizeUkSearch(entry.uk).includes(normalized);
      const matchedAlias = ukMatches
        ? null
        : (shownAliases(entry).find((alias) => normalizeUkSearch(alias).includes(normalized)) ??
          null);
      const existing = existingByWord.get(entry.uk);
      const existingState: SearchResultView['existingState'] = !existing
        ? 'none'
        : existing.enabled
          ? 'enabled'
          : 'disabled';
      return {
        entry,
        imageUrl: arasaacImageUrl(entry.arasaacId!),
        matchedAlias,
        existingState,
      };
    });
  });

  protected onInput(event: Event): void {
    this.loadDictionary();
    this.query.set((event.target as HTMLInputElement).value);
  }

  protected selectEntry(entry: VocabularyEntry): void {
    this.wordSelect.emit(entry);
    this.query.set('');
  }
}
