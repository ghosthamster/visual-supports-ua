import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { BoardSession } from './board-session';

@Component({
  selector: 'app-board-load-state',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (session.error()) {
      <h1>Не вдалося відкрити дошку</h1>
      <p role="alert">{{ session.error() }}</p>
      @if (session.fromKid()) {
        <a class="vs-btn" routerLink="/kid">Назад на дитячий екран</a>
      } @else {
        <a class="vs-btn" routerLink="/">До моїх дошок</a>
      }
    } @else {
      <p role="status">Відкриваю дошку…</p>
    }
  `,
})
export class BoardLoadState {
  protected readonly session = inject(BoardSession);
}
