import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { Scale } from '../../core/scale';
import { pickReadableTextColor } from '../boards/color-contrast';
import { fitPoster, STRATEGY_PREFIX } from './poster-fit';

/** One scale as a full A4 poster. Goes inside an `app-print-sheet`. */
@Component({
  selector: 'app-scale-poster',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './scale-poster.html',
  styleUrl: './scale-poster.scss',
})
export class ScalePoster {
  readonly scale = input.required<Scale>();
  readonly images = input.required<ReadonlyMap<string, string>>();

  protected readonly fit = computed(() => fitPoster(this.scale()));
  protected readonly strategyPrefix = STRATEGY_PREFIX;

  protected badgeTextColor(hex: string): string {
    return pickReadableTextColor(hex) ?? '#ffffff';
  }
}
