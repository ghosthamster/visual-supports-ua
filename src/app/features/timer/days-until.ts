import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DOCUMENT,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { HideBrokenPicture } from '../../core/hide-broken-picture';
import type { SymbolRecord } from '../../core/models';
import { SymbolLibraryService } from '../../core/services/symbol-library.service';
import { counted } from '../../core/silent-words';
import { fitText } from '../boards/observation-sheet/observation-layout';
import { PrintHint } from '../boards/print-hint/print-hint';
import { fitPaperToScreen } from '../boards/print-sheet/fit-paper';
import { PrintSheet } from '../boards/print-sheet/print-sheet';
import { SymbolPicker } from '../symbols/symbol-picker';

const MIN_DAYS = 3;
const MAX_DAYS = 14;
const WEEK = 7;
/** What the caption has of the width of the sheet, and its largest size. */
const CAPTION_MM = 176;
const CAPTION_PT = 40;

const daysText = (count: number) => counted(count, ['день', 'дні', 'днів']);

/**
 * «Скільки днів до…»: a sheet for a child who waits for an event or worries about it. One box a day to
 * cross off in the evening, and then a large picture of the event. The number in the first open box is
 * how many days are left. Only paper: the app stores neither the days nor the choice of the picture.
 */
@Component({
  selector: 'app-days-until',
  imports: [HideBrokenPicture, PrintHint, PrintSheet, SymbolPicker],
  templateUrl: './days-until.html',
  styleUrl: './days-until.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DaysUntil {
  private readonly library = inject(SymbolLibraryService);
  private readonly window = inject(DOCUMENT).defaultView;
  private readonly picker = viewChild.required(SymbolPicker);

  protected readonly choices = Array.from({ length: MAX_DAYS - MIN_DAYS + 1 }, (_, i) => ({
    days: MIN_DAYS + i,
    text: daysText(MIN_DAYS + i),
  }));
  protected readonly days = signal(WEEK);
  protected readonly numbers = computed(() =>
    Array.from({ length: this.days() }, (_, i) => this.days() - i),
  );
  /** A second week stands under the first, each day under the same day of the week. */
  protected readonly columns = computed(() => Math.min(this.days(), WEEK));
  /** What to say after the first evening. */
  protected readonly afterFirst = computed(() => daysText(this.days() - 1));

  protected readonly event = signal<SymbolRecord | null>(null);
  protected readonly image = signal('');
  protected readonly captionPt = computed(
    () => fitText(this.event()?.labelUk ?? '', CAPTION_MM, CAPTION_PT).pt,
  );

  constructor() {
    fitPaperToScreen();
    effect((onCleanup) => {
      const event = this.event();
      if (!event) return;
      this.image.set(this.library.acquireObjectUrl(event));
      if (event.imageBlob) onCleanup(() => this.library.releaseObjectUrl(event.id));
    });
  }

  protected pick(): void {
    this.picker().open();
  }

  protected print(): void {
    this.window?.print();
  }
}
