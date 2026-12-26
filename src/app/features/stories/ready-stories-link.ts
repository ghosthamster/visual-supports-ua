import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ListFilterMemory } from '../../core/list-filters';
import { foundLabel, readyFinds } from '../../core/ready-finds';

interface Found {
  query: string;
  count: number;
  namesAChild: (childNames: readonly string[]) => boolean;
}
const NOTHING: Found = { query: '', count: 0, namesAChild: () => false };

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

  protected readonly found = readyFinds<Found>(this.query, NOTHING, async () => {
    const { namesAChild, searchReadyStories } = await import('./story-search');
    return (query) => ({
      query,
      count: searchReadyStories(query).length,
      namesAChild: (names) => namesAChild(query, names),
    });
  });
  // From `found`, not from the field: while a new search loads, the link stays the one that was checked.
  private readonly private = computed(() => this.found().namesAChild(this.childNames()));
  protected readonly address = computed(() => (this.private() ? {} : { q: this.found().query }));
  protected readonly state = computed(() =>
    this.private() ? this.filters.state({ query: this.found().query }) : undefined,
  );
  protected readonly label = computed(() =>
    foundLabel(this.found().count, 'готову історію', 'готові історії', 'готових історій'),
  );
}
