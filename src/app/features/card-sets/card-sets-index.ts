import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  CARD_SETS_PRESETS,
  CardSetItem,
  CardSetPreset,
  formatCardCountUk,
  resolvePresetCards,
} from './card-sets.data';

interface CardSetTileView {
  readonly preset: CardSetPreset;
  readonly previewCards: readonly CardSetItem[];
  readonly totalCount: number;
  readonly countLabel: string;
}

@Component({
  selector: 'app-card-sets-index',
  imports: [RouterLink],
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
    };
  });
}
