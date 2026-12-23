import { ChangeDetectionStrategy, Component, effect, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

/**
 * «Знайдено N готових історій» under a board search that found nothing. The stories are loaded only
 * then: the home page must not download them.
 */
@Component({
  selector: 'app-ready-stories-link',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: '../library/controls.scss',
  template: `
    <p role="status">
      @if (count()) {
        <a routerLink="/stories" [queryParams]="{ q: query().trim() }">{{ label() }}</a>
      }
    </p>
  `,
})
export class ReadyStoriesLink {
  readonly query = input.required<string>();
  protected readonly count = signal(0);

  constructor() {
    effect((onCleanup) => {
      const query = this.query().trim();
      let current = true;
      onCleanup(() => (current = false));
      if (!query) {
        this.count.set(0);
        return;
      }
      import('./story-search').then(
        ({ searchReadyStories }) => {
          if (current) this.count.set(searchReadyStories(query).length);
        },
        // Offline before the chunk was cached: the page simply has no link.
        () => undefined,
      );
    });
  }

  protected label(): string {
    const count = this.count();
    const form = new Intl.PluralRules('uk').select(count);
    if (form === 'one') return `Знайдено ${count} готову історію`;
    return `Знайдено ${count} ${form === 'few' ? 'готові історії' : 'готових історій'}`;
  }
}
