import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  ViewEncapsulation,
} from '@angular/core';
import { weekColumns } from '../../core/week';
import { BoardView, ScheduleViewSwitch, ShowBoard } from '../boards';
import { BoardLoadState } from './board-load-state';
import { BoardSession, RELOAD_ON_CONFLICT } from './board-session';

@Component({
  selector: 'app-board-show-page',
  imports: [BoardLoadState, BoardView, ScheduleViewSwitch, ShowBoard],
  providers: [BoardSession, { provide: RELOAD_ON_CONFLICT, useValue: true }],
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  styleUrl: './board-show-page.scss',
  host: {
    '(window:beforeunload)': 'session.guardUnload($event)',
    '(document:visibilitychange)': 'onVisibilityChange()',
  },
  template: `
    @if (session.preview(); as board) {
      <app-show-board
        [title]="board.title"
        [highContrast]="board.style.highContrast"
        [boardColor]="board.style.boardColor"
        [closeOnExit]="false"
        [showReset]="hasDone()"
        (exit)="session.goBack()"
        (resetBoard)="session.resetDone()"
      >
        <!-- The adult can change how a schedule is shown; the child's screen has no such button. -->
        @if (board.type === 'schedule' && !session.fromKid()) {
          <app-schedule-view-switch
            showToolbar
            [current]="board.style.showMode ?? 'all'"
            (modeChange)="session.setShowMode($event)"
          />
        }
        @if (session.status() === 'failed') {
          <div class="save-error" role="alert">
            Не вдалося зберегти зміни.
            <button class="vs-btn" type="button" (click)="session.flush()">Повторити</button>
          </div>
        }
        <div class="presentation">
          <app-board-view
            [board]="board"
            [symbolImages]="session.images()"
            [symbolLabels]="session.labels()"
            mode="show"
            [(day)]="session.day"
            (toggleDone)="session.toggle($event)"
            (resetAll)="session.resetDone()"
            (choiceSelect)="session.selectChoice($event)"
          />
        </div>
      </app-show-board>
    } @else {
      <app-board-load-state />
    }
  `,
})
export class BoardShowPage {
  readonly session = inject(BoardSession);
  protected readonly hasDone = computed(() => {
    const board = this.session.preview();
    const items =
      board?.type === 'week' ? weekColumns(board)[this.session.day()]?.items : board?.items;
    return !!items?.some((item) => item.done);
  });

  protected onVisibilityChange(): void {
    if (document.visibilityState === 'visible') void this.session.checkForChanges();
  }
}
