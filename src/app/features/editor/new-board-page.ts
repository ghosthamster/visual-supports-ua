import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { BoardRepository } from '../../core/services/board-repository';

@Component({
  selector: 'app-new-board-page',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (error()) {
      <p role="alert">{{ error() }}</p>
      <a class="vs-btn" routerLink="/">До моїх дошок</a>
    } @else {
      <p role="status">Створюю дошку…</p>
    }
  `,
})
export class NewBoardPage {
  protected readonly error = signal('');

  constructor() {
    const type = inject(ActivatedRoute).snapshot.paramMap.get('type');
    if (
      type !== 'firstThen' &&
      type !== 'choice' &&
      type !== 'schedule' &&
      type !== 'token' &&
      type !== 'week'
    ) {
      this.error.set('Невідомий тип дошки.');
      return;
    }
    const router = inject(Router);
    const destroyRef = inject(DestroyRef);
    inject(BoardRepository)
      .create(type)
      .then((board) => {
        if (!destroyRef.destroyed) {
          void router.navigate(['/board', board.id, 'edit'], { replaceUrl: true });
        }
      })
      .catch(() => this.error.set('Не вдалося створити дошку. Спробуйте ще раз.'));
  }
}
