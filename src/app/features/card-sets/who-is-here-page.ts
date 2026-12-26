import { ChangeDetectionStrategy, Component, computed, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { HideBrokenPicture } from '../../core/hide-broken-picture';
import { PrintHint } from '../boards/print-hint/print-hint';
import { fitPaperToScreen } from '../boards/print-sheet/fit-paper';
import { PrintSheet } from '../boards/print-sheet/print-sheet';
import { printWhenReady } from '../boards/print-sheet/print-when-ready';
import { CardLettering, cardLettering } from './card-lettering';
import { arasaacImageUrl } from './card-sets.data';
import {
  WHO_IS_HERE,
  WHO_IS_HERE_MAX,
  WHO_IS_HERE_MIN,
  WHO_IS_HERE_STEPS,
  WHO_IS_HERE_ZONES,
  whoIsHereLayout,
} from './who-is-here';

@Component({
  selector: 'app-who-is-here-page',
  imports: [CardLettering, FormsModule, HideBrokenPicture, PrintHint, PrintSheet, RouterLink],
  templateUrl: './who-is-here-page.html',
  styleUrls: ['./print-kit.scss', './who-is-here-page.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WhoIsHerePage {
  protected readonly text = WHO_IS_HERE;
  protected readonly steps = WHO_IS_HERE_STEPS;
  protected readonly counts = Array.from(
    { length: WHO_IS_HERE_MAX - WHO_IS_HERE_MIN + 1 },
    (_, i) => WHO_IS_HERE_MIN + i,
  );

  protected readonly count = signal(WHO_IS_HERE_MAX);
  protected readonly lettering = cardLettering();

  protected readonly layout = computed(() => whoIsHereLayout(this.count()));
  protected readonly children = computed(() => Array.from({ length: this.count() }, (_, i) => i));
  protected readonly title = computed(() => this.lettering.format(WHO_IS_HERE.titleUk));
  protected readonly zones = computed(() =>
    WHO_IS_HERE_ZONES.map(({ id, label, arasaacId }) => ({
      id,
      label: this.lettering.format(label),
      imageUrl: arasaacImageUrl(arasaacId),
    })),
  );

  protected readonly print = printWhenReady();

  constructor() {
    fitPaperToScreen();
  }
}
