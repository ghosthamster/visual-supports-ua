import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  ViewEncapsulation,
} from '@angular/core';
import { ARASAAC_ATTRIBUTION } from '../../core/models';
import { grid, TalkBoard } from '../../core/talk-board';
import { PrintSheet } from '../boards/print-sheet/print-sheet';
import { getFitzgeraldSpecForGroup } from '../card-sets/card-sets.data';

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
                <span [class.long]="cell.label.length > 16">{{ cell.label }}</span>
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
}
