import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { StorySession } from './story-session';

@Component({
  selector: 'app-story-load-state',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (session.error()) {
      <h1>Не вдалося відкрити історію</h1>
      <p role="alert">{{ session.error() }}</p>
      @if (session.fromKid()) {
        <a class="vs-btn" routerLink="/kid">Назад на дитячий екран</a>
      } @else {
        <a class="vs-btn" routerLink="/stories">До соціальних історій</a>
      }
    } @else {
      <p role="status">Відкриваю історію…</p>
    }
  `,
})
export class StoryLoadState {
  protected readonly session = inject(StorySession);
}
