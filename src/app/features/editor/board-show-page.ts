import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  ViewEncapsulation,
} from '@angular/core';
import { BoardView, ShowBoard } from '../boards';
import { BoardLoadState } from './board-load-state';
import { BoardSession } from './board-session';

@Component({
  selector: 'app-board-show-page',
  imports: [BoardLoadState, BoardView, ShowBoard],
  providers: [BoardSession],
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  styleUrl: './board-show-page.scss',
  host: { '(window:beforeunload)': 'session.guardUnload($event)' },
  template: `
    @if (session.preview(); as board) {
      <app-show-board
        [title]="board.title"
        [highContrast]="board.style.highContrast"
        [boardColor]="board.style.boardColor"
        [closeOnExit]="false"
        [showReset]="hasDone() && session.status() !== 'conflict'"
        (exit)="session.goBack()"
        (resetBoard)="session.resetDone()"
      >
        @if (session.status() === 'conflict') {
          <div class="save-error" role="alert">
            Картки змінено в іншій вкладці. Прогрес не збережено.
            <button class="vs-btn" type="button" (click)="session.reload()">
              Завантажити нову версію
            </button>
          </div>
        } @else if (session.status() === 'failed') {
          <div class="save-error" role="alert">
            Не вдалося зберегти зміни.
            <button class="vs-btn" type="button" (click)="session.flush()">Повторити</button>
          </div>
        }
        <div class="presentation" [attr.inert]="session.status() === 'conflict' ? '' : null">
          <app-board-view
            [board]="board"
            [symbolImages]="session.images()"
            [symbolLabels]="session.labels()"
            mode="show"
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
  protected readonly hasDone = computed(() =>
    Boolean(this.session.preview()?.items.some((item) => item.done)),
  );
}
