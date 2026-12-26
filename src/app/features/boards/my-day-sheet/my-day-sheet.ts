import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { HideBrokenPicture } from '../../../core/hide-broken-picture';
import type { Board } from '../../../core/models';
import { CANCELLED_WORD } from '../../../core/plan-change';
import {
  formatLabelCase,
  resolveBoardFontStack,
  type SymbolImageMap,
  type SymbolLabelMap,
} from '../board-ui.types';
import { CancelMark } from '../cancel-mark';
import { PrintSheet } from '../print-sheet/print-sheet';
import {
  CARD_GAP_MM,
  GAP_MM,
  HEAD_MM,
  layOutMyDay,
  MARK_MM,
  myDaySteps,
  NUMBER_MM,
  TELL_MM,
} from './my-day-layout';

/**
 * «Мій день» of a schedule, which the child takes home to show what happened: every step with a large
 * picture to point to, a box to tick and a short line, all filled in by hand. It tells what the child
 * did, never how the child behaved. Only paper: the app asks for no marks and stores none. The pictures
 * always print, whatever the board itself shows.
 */
@Component({
  selector: 'app-my-day-sheet',
  imports: [CancelMark, HideBrokenPicture, PrintSheet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './my-day-sheet.scss',
  template: `
    @let sheet = layout();
    @for (page of sheet.pages; track $index; let last = $last) {
      <app-print-sheet
        [attribution]="attribution()"
        [owner]="owner()"
        [showCutMarks]="false"
        [showVelcroDots]="false"
        [matchPrintLayout]="true"
        [isLast]="last"
      >
        <header [style.height.mm]="headMm">
          <h2>Мій день</h2>
          @if (sheet.pages.length > 1) {
            <span>{{ $index + 1 }} з {{ sheet.pages.length }}</span>
          }
          <p>Дата<span class="line"></span></p>
        </header>
        <ul
          [style.gap.mm]="gapMm"
          [style.grid-template-columns]="'repeat(' + sheet.columns + ', minmax(0, 1fr))'"
          [style.grid-auto-rows.mm]="sheet.cardMm"
        >
          @for (card of page.cards; track $index) {
            <li [style.gap.mm]="cardGapMm">
              <span
                class="picture"
                [style.width.mm]="sheet.pictureMm"
                [style.height.mm]="sheet.pictureMm"
              >
                @if (symbolImages()[card.symbolId]; as image) {
                  <img appHideBroken crossorigin="anonymous" [src]="image" alt="" />
                }
                @if (card.number === null) {
                  <app-cancel-mark [word]="cancelledWord()" />
                }
              </span>
              <span class="beside">
                <span class="number" [style.height.mm]="numberMm">{{ card.number ?? '–' }}</span>
                <span
                  class="word"
                  [style.max-height.mm]="sheet.wordRoomMm"
                  [style.font-size.pt]="card.pt"
                  [style.font-family]="font()"
                  >{{ card.text }}</span
                >
                @if (card.number !== null) {
                  <span class="mark" [style.height.mm]="markMm">
                    <span class="box"></span><span class="line"></span>
                  </span>
                }
              </span>
            </li>
          }
        </ul>
        @if (last) {
          <section [style.height.mm]="page.likedMm" [style.margin-top.mm]="gapMm">
            <h3>Мені сподобалось</h3>
          </section>
          <p class="tell" [style.height.mm]="tellMm">
            Що розповісти вдома<span class="line"></span>
          </p>
        }
      </app-print-sheet>
    }
  `,
})
export class MyDaySheet {
  readonly board = input.required<Board>();
  readonly symbolImages = input<SymbolImageMap>({});
  readonly symbolLabels = input<SymbolLabelMap>({});
  readonly attribution = input('');
  /** The child's name, when the adult wants it on paper. */
  readonly owner = input('');

  protected readonly headMm = HEAD_MM;
  protected readonly gapMm = GAP_MM;
  protected readonly cardGapMm = CARD_GAP_MM;
  protected readonly numberMm = NUMBER_MM;
  protected readonly markMm = MARK_MM;
  protected readonly tellMm = TELL_MM;
  protected readonly font = computed(() => resolveBoardFontStack(this.board().style.fontFamily));
  protected readonly cancelledWord = computed(() =>
    formatLabelCase(CANCELLED_WORD, this.board().style.letterCase),
  );
  protected readonly layout = computed(() => {
    const { items, style } = this.board();
    return layOutMyDay(
      myDaySteps(items, this.symbolLabels(), style.letterCase),
      this.attribution(),
      style.fontFamily,
    );
  });
}
