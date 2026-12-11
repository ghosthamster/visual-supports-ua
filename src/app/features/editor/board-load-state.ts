import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { BoardSession } from './board-session';

@Component({
  selector: 'app-board-load-state',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (session.error()) {
      <p role="alert">{{ session.error() }}</p>
      <a class="vs-btn" routerLink="/">До моїх дошок</a>
    } @else {
      <p role="status">Відкриваю дошку…</p>
    }
  `,
})
export class BoardLoadState {
  protected readonly session = inject(BoardSession);
}
