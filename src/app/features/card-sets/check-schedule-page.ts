import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { HideBrokenPicture } from '../../core/hide-broken-picture';
import { ARASAAC_ATTRIBUTION, type SymbolRecord } from '../../core/models';
import { SymbolLibraryService } from '../../core/services/symbol-library.service';
import { PrintHint } from '../boards/print-hint/print-hint';
import { fitPaperToScreen } from '../boards/print-sheet/fit-paper';
import { PrintSheet } from '../boards/print-sheet/print-sheet';
import { printWhenReady } from '../boards/print-sheet/print-when-ready';
import { SymbolPicker } from '../symbols/symbol-picker';
import { CardLettering, cardLettering } from './card-lettering';
import { arasaacImageUrl } from './card-sets.data';
import {
  CHECK_SCHEDULE,
  CHECK_SCHEDULE_CARDS,
  CHECK_SCHEDULE_PICTURE,
  CHECK_SCHEDULE_STEPS,
} from './check-schedule';

@Component({
  selector: 'app-check-schedule-page',
  imports: [CardLettering, HideBrokenPicture, PrintHint, PrintSheet, RouterLink, SymbolPicker],
  templateUrl: './check-schedule-page.html',
  styleUrls: ['./print-kit.scss', './check-schedule-page.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CheckSchedulePage {
  private readonly library = inject(SymbolLibraryService);
  private readonly picker = viewChild.required(SymbolPicker);
  private readonly pickButton = viewChild.required<ElementRef<HTMLElement>>('pickButton');

  protected readonly text = CHECK_SCHEDULE;
  protected readonly steps = CHECK_SCHEDULE_STEPS;
  protected readonly cards = Array.from({ length: CHECK_SCHEDULE_CARDS }, (_, i) => i);
  protected readonly lettering = cardLettering();
  protected readonly label = computed(() => this.lettering.format(CHECK_SCHEDULE.titleUk));

  /** The teacher's own sign, until the page is left. */
  protected readonly own = signal<SymbolRecord | null>(null);
  protected readonly imageUrl = signal(arasaacImageUrl(CHECK_SCHEDULE_PICTURE));
  /** The sheet has one picture: under the teacher's own photo the authors of pictograms would be wrong. */
  protected readonly attribution = computed(() =>
    this.own()?.source === 'photo' ? '' : ARASAAC_ATTRIBUTION,
  );

  protected readonly print = printWhenReady();

  constructor() {
    fitPaperToScreen();
    effect((cleanup) => {
      const own = this.own();
      this.imageUrl.set(
        own ? this.library.acquireObjectUrl(own) : arasaacImageUrl(CHECK_SCHEDULE_PICTURE),
      );
      if (own?.imageBlob) cleanup(() => this.library.releaseObjectUrl(own.id));
    });
  }

  protected pick(): void {
    void this.picker().open();
  }

  /** The pressed button goes away. */
  protected reset(): void {
    this.own.set(null);
    this.pickButton().nativeElement.focus();
  }
}
