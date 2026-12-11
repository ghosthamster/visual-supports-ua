import { ChangeDetectionStrategy, Component, inject, ViewEncapsulation } from '@angular/core';
import { Router } from '@angular/router';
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
  template: `
    @if (session.status() === 'failed') {
      <p role="alert">Не вдалося зберегти зміни.</p>
      <button class="vs-btn" type="button" (click)="session.flush()">Повторити</button>
      <button class="vs-btn vs-btn--secondary" type="button" (click)="exit()">Вийти</button>
    } @else if (session.preview(); as board) {
      <app-show-board
        [title]="board.title"
        [highContrast]="board.style.highContrast"
        [boardColor]="board.style.boardColor"
        (exit)="exit()"
      >
        <div class="presentation">
          <app-board-view
            [board]="board"
            [symbolImages]="session.images()"
            [symbolLabels]="session.labels()"
            mode="show"
            (toggleDone)="session.toggle($event)"
          />
          <button class="vs-btn vs-btn--secondary" type="button" (click)="reset()">Скинути</button>
        </div>
      </app-show-board>
    } @else {
      <app-board-load-state />
    }
  `,
})
export class BoardShowPage {
  readonly session = inject(BoardSession);
  private readonly router = inject(Router);

  protected reset(): void {
    const board = this.session.board()!;
    const items = board.items.map((item) => ({ ...item, done: false }));
    this.session.change({ ...board, items });
  }

  protected exit(): void {
    const id = this.session.board()!.id;
    void this.router.navigate(this.session.fromLibrary ? ['/'] : ['/board', id, 'edit'], {
      replaceUrl: true,
    });
  }
}
