import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { PrintSheet } from '../boards/print-sheet/print-sheet';
import { fitPaperToScreen } from '../boards/print-sheet/fit-paper';
import type { PieceCount } from './timer-settings';

/** The countdown on paper: four strips on an A4 sheet, to cut out and then tear or fold. */
@Component({
  selector: 'app-count-strip',
  imports: [PrintSheet],
  template: `
    <app-print-sheet
      attribution=""
      [showCutMarks]="false"
      [showVelcroDots]="false"
      [matchPrintLayout]="true"
      [isLast]="true"
    >
      <div class="strips">
        @for (strip of [1, 2, 3, 4]; track strip) {
          <div class="strip">
            @for (number of numbers(); track number) {
              <span class="square">{{ number }}</span>
            }
            <span class="next">Потім</span>
          </div>
        }
      </div>
    </app-print-sheet>
  `,
  styleUrl: './count-strip.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[style.--count]': 'pieces()' },
})
export class CountStrip {
  readonly pieces = input.required<PieceCount>();
  protected readonly numbers = computed(() =>
    Array.from({ length: this.pieces() }, (_, i) => this.pieces() - i),
  );

  constructor() {
    fitPaperToScreen();
  }
}
