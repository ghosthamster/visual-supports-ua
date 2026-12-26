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
import { CHECK_SCHEDULE, CHECK_SCHEDULE_PICTURE, CHECK_SCHEDULE_WORDS } from './check-schedule';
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

/** The tile of a printed kit, which has a page of its own. */
function kitTile(
  kit: { readonly id: string; readonly titleUk: string; readonly descriptionUk: string },
  words: string,
  arasaacIds: readonly number[],
  sheets: number,
): CardSetTileView {
  return {
    id: kit.id,
    title: kit.titleUk,
    description: kit.descriptionUk,
    pictures: arasaacIds.map(arasaacImageUrl),
    countLabel: formatSheetCountUk(sheets),
    haystack: normalizeUkSearch([kit.titleUk, kit.descriptionUk, words].join(' ')),
  };
}

const KIT_TILES: readonly CardSetTileView[] = [
  kitTile(
    WHO_IS_HERE,
    WHO_IS_HERE_WORDS,
    WHO_IS_HERE_ZONES.map(({ arasaacId }) => arasaacId),
    2,
  ),
  // The same picture twice: a card and its place.
  kitTile(
    CHECK_SCHEDULE,
    CHECK_SCHEDULE_WORDS,
    [CHECK_SCHEDULE_PICTURE, CHECK_SCHEDULE_PICTURE],
    1,
  ),
];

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
    return preset.id === WHO_IS_HERE_AFTER ? [tile, ...KIT_TILES] : [tile];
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
