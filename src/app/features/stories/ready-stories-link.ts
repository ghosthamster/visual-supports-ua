import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ListFilterMemory } from '../../core/list-filters';
import { foundLabel, readyFinds } from '../../core/ready-finds';

const NOTHING = { count: 0, private: false };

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
      @if (found().count) {
        <a routerLink="/stories" [queryParams]="address()" [state]="state()">{{ label() }}</a>
      }
    </p>
  `,
})
export class ReadyStoriesLink {
  private readonly filters = inject(ListFilterMemory);
  readonly query = input.required<string>();
  /** A search that names one of them goes along with the history, never in the address. */
  readonly childNames = input<readonly string[]>([]);

  protected readonly found = readyFinds(this.query, NOTHING, async () => {
    const { namesAChild, searchReadyStories } = await import('./story-search');
    return (query) => ({
      count: searchReadyStories(query).length,
      private: namesAChild(query, this.childNames()),
    });
  });
  protected readonly address = computed(() =>
    this.found().private ? {} : { q: this.query().trim() },
  );
  protected readonly state = computed(() =>
    this.found().private ? this.filters.state({ query: this.query().trim() }) : undefined,
  );
  protected readonly label = computed(() =>
    foundLabel(this.found().count, 'готову історію', 'готові історії', 'готових історій'),
  );
}
