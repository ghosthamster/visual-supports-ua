import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DOCUMENT,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { HideBrokenPicture } from '../../core/hide-broken-picture';
import type { LetterCase } from '../../core/models';
import { PrintHint } from '../boards/print-hint/print-hint';
import { fitPaperToScreen } from '../boards/print-sheet/fit-paper';
import { PrintSheet } from '../boards/print-sheet/print-sheet';
import { printWhenReady } from '../boards/print-sheet/print-when-ready';
import {
  arasaacImageUrl,
  CARD_FONT_OPTIONS,
  type CardFont,
  formatCardLabel,
  loadCardSetsPrintSettings,
  resolveCardFontStack,
} from './card-sets.data';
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
  imports: [FormsModule, HideBrokenPicture, PrintHint, PrintSheet, RouterLink],
  templateUrl: './who-is-here-page.html',
  styleUrl: './who-is-here-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WhoIsHerePage {
  /** The letters start as on the printed card sets; nothing chosen here is stored. */
  private readonly saved = loadCardSetsPrintSettings(this.storage());

  protected readonly text = WHO_IS_HERE;
  protected readonly steps = WHO_IS_HERE_STEPS;
  protected readonly fonts = CARD_FONT_OPTIONS;
  protected readonly counts = Array.from(
    { length: WHO_IS_HERE_MAX - WHO_IS_HERE_MIN + 1 },
    (_, i) => WHO_IS_HERE_MIN + i,
  );

  protected readonly count = signal(WHO_IS_HERE_MAX);
  protected readonly letterCase = signal<LetterCase>(this.saved.letterCase);
  protected readonly font = signal<CardFont>(this.saved.font);

  protected readonly layout = computed(() => whoIsHereLayout(this.count()));
  protected readonly children = computed(() => Array.from({ length: this.count() }, (_, i) => i));
  protected readonly fontStack = computed(() => resolveCardFontStack(this.font()));
  protected readonly title = computed(() =>
    formatCardLabel(WHO_IS_HERE.titleUk, this.letterCase()),
  );
  protected readonly zones = computed(() =>
    WHO_IS_HERE_ZONES.map(({ id, label, arasaacId }) => ({
      id,
      label: formatCardLabel(label, this.letterCase()),
      imageUrl: arasaacImageUrl(arasaacId),
    })),
  );

  protected readonly print = printWhenReady();

  constructor() {
    fitPaperToScreen();
  }

  private storage(): Storage | null {
    try {
      return inject(DOCUMENT).defaultView?.localStorage ?? null;
    } catch {
      // Accessing localStorage can throw when site data is blocked.
      return null;
    }
  }
}
