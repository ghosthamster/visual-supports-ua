import { ChangeDetectionStrategy, Component, computed, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { keptFilters } from '../../core/list-filters';
import { HideBrokenPicture } from '../../core/hide-broken-picture';
import {
  arasaacImageUrl,
  CARD_SETS_PRESETS,
  formatCardCountUk,
  formatSheetCountUk,
  normalizeUkSearch,
  resolvePresetCards,
} from './card-sets.data';
import {
  WHO_IS_HERE,
  WHO_IS_HERE_AFTER,
  WHO_IS_HERE_WORDS,
  WHO_IS_HERE_ZONES,
} from './who-is-here';

interface CardSetTileView {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly pictures: readonly string[];
  readonly countLabel: string;
  /** Title, description and card names in one lower-cased string, for the search box. */
  readonly haystack: string;
}

const WHO_IS_HERE_TILE: CardSetTileView = {
  id: WHO_IS_HERE.id,
  title: WHO_IS_HERE.titleUk,
  description: WHO_IS_HERE.descriptionUk,
  pictures: WHO_IS_HERE_ZONES.map(({ arasaacId }) => arasaacImageUrl(arasaacId)),
  countLabel: formatSheetCountUk(2),
  haystack: normalizeUkSearch(
    [WHO_IS_HERE.titleUk, WHO_IS_HERE.descriptionUk, WHO_IS_HERE_WORDS].join(' '),
  ),
};

@Component({
  selector: 'app-card-sets-index',
  imports: [HideBrokenPicture, RouterLink],
  templateUrl: './card-sets-index.html',
  styleUrl: './card-sets-index.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CardSetsIndex {
  protected readonly sets: readonly CardSetTileView[] = CARD_SETS_PRESETS.flatMap((preset) => {
    const cards = resolvePresetCards(preset);
    const tile: CardSetTileView = {
      id: preset.id,
      title: preset.titleUk,
      description: preset.descriptionUk,
      pictures: cards.slice(0, 4).map(({ imageUrl }) => imageUrl),
      countLabel: formatCardCountUk(cards.length),
      haystack: normalizeUkSearch(
        [preset.titleUk, preset.descriptionUk, ...cards.map((card) => card.label)].join(' '),
      ),
    };
    return preset.id === WHO_IS_HERE_AFTER ? [tile, WHO_IS_HERE_TILE] : [tile];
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
