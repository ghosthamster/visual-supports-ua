import { ChangeDetectionStrategy, Component, computed, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { keptFilters } from '../../core/list-filters';
import { HideBrokenPicture } from '../../core/hide-broken-picture';
import {
  CARD_SETS_PRESETS,
  CardSetItem,
  CardSetPreset,
  formatCardCountUk,
  normalizeUkSearch,
  resolvePresetCards,
} from './card-sets.data';

interface CardSetTileView {
  readonly preset: CardSetPreset;
  readonly previewCards: readonly CardSetItem[];
  readonly totalCount: number;
  readonly countLabel: string;
  /** Title, description and card names in one lower-cased string, for the search box. */
  readonly haystack: string;
}

@Component({
  selector: 'app-card-sets-index',
  imports: [HideBrokenPicture, RouterLink],
  templateUrl: './card-sets-index.html',
  styleUrl: './card-sets-index.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CardSetsIndex {
  protected readonly sets: readonly CardSetTileView[] = CARD_SETS_PRESETS.map((preset) => {
    const cards = resolvePresetCards(preset);
    return {
      preset,
      previewCards: cards.slice(0, 4),
      totalCount: cards.length,
      countLabel: formatCardCountUk(cards.length),
      haystack: normalizeUkSearch(
        [preset.titleUk, preset.descriptionUk, ...cards.map((card) => card.label)].join(' '),
      ),
    };
  });

  protected readonly filters = keptFilters();
  protected readonly query = signal(this.filters.kept.query ?? '');
  protected readonly visible = computed(() => {
    const words = normalizeUkSearch(this.query()).split(/\s+/).filter(Boolean);
    return words.length
      ? this.sets.filter((item) => words.every((word) => item.haystack.includes(word)))
      : this.sets;
  });

  constructor() {
    this.filters.follow(() => ({ query: this.query() }));
  }
}
