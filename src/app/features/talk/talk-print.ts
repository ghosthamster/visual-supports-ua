import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  ViewEncapsulation,
} from '@angular/core';
import { ARASAAC_ATTRIBUTION } from '../../core/models';
import { grid, TalkBoard } from '../../core/talk-board';
import { fitLabel } from '../boards/label-fit';
import { PrintSheet } from '../boards/print-sheet/print-sheet';
import { getFitzgeraldSpecForGroup } from '../card-sets/card-sets.data';
import { fitPaperToScreen } from '../boards/print-sheet/fit-paper';

@Component({
  selector: 'app-talk-print',
  imports: [PrintSheet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  styleUrl: './talk-print.scss',
  host: { '[class.landscape]': 'landscape()' },
  template: `
    <app-print-sheet
      [format]="landscape() ? 'whiteboard' : 'a4'"
      [attribution]="attribution()"
      [showCutMarks]="cuts()"
      [showVelcroDots]="false"
      [isLast]="true"
    >
      <h2>{{ board().title }}</h2>
      <div
        class="paper-grid"
        [class.cuts]="cuts()"
        [style.--rows]="layout().rows"
        [style.--columns]="layout().columns"
      >
        @for (cell of visible(); track $index) {
          <div class="paper-slot">
            <div class="paper-cell" [style.--key]="cell?.group ? color(cell!.group!).color : null">
              @if (cell) {
                @if (images().get(cell.symbolId); as url) {
                  <img crossorigin="anonymous" [src]="url" alt="" />
                }
                <span [style.font-size.pt]="labelPt(cell.label)">{{ cell.label }}</span>
              }
            </div>
          </div>
        }
      </div>
    </app-print-sheet>
  `,
})
export class TalkPrint {
  readonly board = input.required<TalkBoard>();
  readonly images = input.required<Map<string, string>>();
  readonly landscape = input(false);
  readonly cuts = input(false);
  readonly attribution = input<string>(ARASAAC_ATTRIBUTION);
  protected readonly layout = computed(() => grid(this.board().size));
  protected readonly visible = computed(() => this.board().cells.slice(0, this.layout().count));
  protected readonly color = getFitzgeraldSpecForGroup;

  constructor() {
    fitPaperToScreen();
  }

  /** Shrinks a label only when a word is too wide for the column or it needs a fourth line. */
  protected labelPt(label: string): number {
    // The printed sheet, less the slot's padding and the cell's border and padding.
    const widthMm = (this.landscape() ? 273 : 186) / this.layout().columns - 2 * (1 + 0.8 + 1);
    return fitLabel(label, { widthMm, font: 'Nunito', maxPt: 12, lines: 3 }).pt;
  }
}
