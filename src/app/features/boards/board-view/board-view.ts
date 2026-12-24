import { ChangeDetectionStrategy, Component, input, model, output } from '@angular/core';
import { Board } from '../../../core/models';
import { BoardMode, SymbolImageMap, SymbolLabelMap } from '../board-ui.types';
import { ChoiceBoard } from '../choice-board/choice-board';
import { FirstThenBoard } from '../first-then-board/first-then-board';
import { ScheduleBoard } from '../schedule-board/schedule-board';
import { WeekBoard } from '../week-board/week-board';
import { TokenBoard } from '../token-board/token-board';

/** Convenience pure dispatcher that renders the matching board template for `board().type`. */
@Component({
  selector: 'app-board-view',
  imports: [FirstThenBoard, ScheduleBoard, TokenBoard, ChoiceBoard, WeekBoard],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[class.mode-show]': 'mode() === "show"',
  },
  styles: `
    :host {
      display: block;
      width: 100%;
    }

    :host(.mode-show) {
      height: 100%;
      display: flex;
      flex-direction: column;
    }
  `,
  template: `
    @switch (board().type) {
      @case ('firstThen') {
        <app-first-then-board
          [board]="board()"
          [symbolImages]="symbolImages()"
          [symbolLabels]="symbolLabels()"
          [mode]="mode()"
          (itemPick)="itemPick.emit($event)"
          (toggleDone)="toggleDone.emit($event)"
          (resetAll)="resetAll.emit()"
        />
      }
      @case ('week') {
        <app-week-board
          [board]="board()"
          [symbolImages]="symbolImages()"
          [symbolLabels]="symbolLabels()"
          [mode]="mode()"
          [(day)]="day"
          (itemPick)="itemPick.emit($event)"
          (toggleDone)="toggleDone.emit($event)"
          (hear)="hear.emit($event)"
          (resetAll)="resetAll.emit()"
        />
      }
      @case ('schedule') {
        <app-schedule-board
          [board]="board()"
          [symbolImages]="symbolImages()"
          [symbolLabels]="symbolLabels()"
          [mode]="mode()"
          (itemPick)="itemPick.emit($event)"
          (toggleDone)="toggleDone.emit($event)"
          (hear)="hear.emit($event)"
          (resetAll)="resetAll.emit()"
        />
      }
      @case ('token') {
        <app-token-board
          [board]="board()"
          [symbolImages]="symbolImages()"
          [symbolLabels]="symbolLabels()"
          [mode]="mode()"
          (toggleDone)="toggleDone.emit($event)"
          (rewardPick)="rewardPick.emit()"
          (resetAll)="resetAll.emit()"
        />
      }
      @case ('choice') {
        <app-choice-board
          [board]="board()"
          [symbolImages]="symbolImages()"
          [symbolLabels]="symbolLabels()"
          [mode]="mode()"
          (itemPick)="itemPick.emit($event)"
          (toggleDone)="toggleDone.emit($event)"
          (resetAll)="resetAll.emit()"
          (choiceSelect)="choiceSelect.emit($event)"
        />
      }
    }
  `,
})
export class BoardView {
  readonly board = input.required<Board>();
  readonly symbolImages = input<SymbolImageMap>({});
  readonly symbolLabels = input<SymbolLabelMap>({});
  readonly mode = input<BoardMode>('edit');

  readonly day = model(0);
  readonly itemPick = output<number>();
  readonly toggleDone = output<number>();
  /** Play the teacher's recording of this card; its progress stays as it is. Null: be quiet. */
  readonly hear = output<number | null>();
  readonly rewardPick = output<void>();
  readonly resetAll = output<void>();
  readonly choiceSelect = output<number | null>();
}
