import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { ARASAAC_ATTRIBUTION, Board } from '../../../core/models';
import { resetProgress } from '../../../core/week';
import { SymbolImageMap, SymbolLabelMap } from '../board-ui.types';
import { ChoiceBoard } from '../choice-board/choice-board';
import { FirstThenBoard } from '../first-then-board/first-then-board';
import { boardPaper, buildBoardsPrintPages } from '../print-layout';
import { PrintFormatSheet } from '../print-format-sheet/print-format-sheet';
import { PrintSheet } from '../print-sheet/print-sheet';
import { ScheduleBoard } from '../schedule-board/schedule-board';
import { WeekPrint } from '../week-board/week-print';
import { TokenBoard } from '../token-board/token-board';

/**
 * Renders one or more boards as an explicit stack of A4 PrintSheet pages.
 * Each board starts on a new sheet, and multi-page boards (schedules, token boards)
 * emit one PrintSheet per physical page with its own crop marks and attribution footer.
 */
@Component({
  selector: 'app-board-print-pages',
  imports: [
    PrintSheet,
    PrintFormatSheet,
    FirstThenBoard,
    ScheduleBoard,
    TokenBoard,
    ChoiceBoard,
    WeekPrint,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 1.5rem;
    }

    @media print {
      :host {
        display: block;
        gap: 0;
      }
    }
  `,
  template: `
    @for (page of pages(); track page.key; let last = $last) {
      <app-print-sheet
        [attribution]="attribution()"
        [owner]="owner()"
        [showCutMarks]="showCutMarks()"
        [showVelcroDots]="showVelcroDots()"
        [highContrast]="page.board.style.highContrast"
        [isLast]="last"
        [sharedPage]="sharedPage()"
        [format]="page.kind === 'week' ? 'whiteboard' : (page.board.style.printFormat ?? 'a4')"
        [paper]="paperOf(page.board)"
      >
        @switch (page.kind) {
          @case ('strips')
          @case ('whiteboard') {
            <app-print-format-sheet
              [page]="page"
              [symbolImages]="symbolImages()"
              [symbolLabels]="symbolLabels()"
              [showCutMarks]="showCutMarks()"
              [showVelcroDots]="showVelcroDots()"
            />
          }
          @case ('week') {
            <app-week-print
              [board]="page.board"
              [symbolImages]="symbolImages()"
              [symbolLabels]="symbolLabels()"
            />
          }
          @case ('firstThen') {
            <app-first-then-board
              [board]="page.board"
              [symbolImages]="symbolImages()"
              [symbolLabels]="symbolLabels()"
              mode="print"
            />
          }
          @case ('choice') {
            <app-choice-board
              [board]="page.board"
              [symbolImages]="symbolImages()"
              [symbolLabels]="symbolLabels()"
              mode="print"
            />
          }
          @case ('schedule') {
            <app-schedule-board
              [board]="page.board"
              [symbolImages]="symbolImages()"
              [symbolLabels]="symbolLabels()"
              mode="print"
              [printSlice]="page.slice"
              [printColumns]="page.columns"
            />
          }
          @case ('token') {
            <app-token-board
              [board]="page.board"
              [symbolImages]="symbolImages()"
              [symbolLabels]="symbolLabels()"
              mode="print"
              printSection="all"
            />
          }
          @case ('token-board') {
            <app-token-board
              [board]="page.board"
              [symbolImages]="symbolImages()"
              [symbolLabels]="symbolLabels()"
              mode="print"
              printSection="board"
            />
          }
          @case ('token-cutouts') {
            <app-token-board
              [board]="page.board"
              [symbolImages]="symbolImages()"
              [symbolLabels]="symbolLabels()"
              mode="print"
              printSection="cutouts"
            />
          }
        }
      </app-print-sheet>
    }
  `,
})
export class BoardPrintPages {
  readonly boards = input.required<readonly Board[]>();
  readonly symbolImages = input<SymbolImageMap>({});
  readonly symbolLabels = input<SymbolLabelMap>({});
  readonly attribution = input<string>(ARASAAC_ATTRIBUTION);
  /** The name to print on every sheet; empty for none. */
  readonly owner = input<string>('');
  readonly showCutMarks = input<boolean>(true);
  readonly showVelcroDots = input<boolean>(true);
  /** Off: the boards print as new. Only the drawing changes, never the board. */
  readonly showTicks = input<boolean>(true);
  /** See the same input of `PrintSheet`. */
  readonly sharedPage = input<boolean>(false);

  protected readonly pages = computed(() =>
    buildBoardsPrintPages(
      this.showTicks()
        ? this.boards()
        : this.boards().map((board) => ({ ...board, items: resetProgress(board) })),
    ),
  );
  protected readonly paperOf = boardPaper;
}
