import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ListFilterMemory } from '../../core/list-filters';
import { foundLabel, readyFinds } from '../../core/ready-finds';

/**
 * «Знайдено N готових дошок» under a search that found none of the teacher's own. The gallery opens
 * with the same search, which goes along with the history: it may name a child.
 */
@Component({
  selector: 'app-ready-boards-link',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './controls.scss',
  template: `
    <p role="status">
      @if (count()) {
        <a routerLink="/templates" [state]="state()">{{ label() }}</a>
      }
    </p>
  `,
})
export class ReadyBoardsLink {
  private readonly filters = inject(ListFilterMemory);
  readonly query = input.required<string>();

  protected readonly count = readyFinds(this.query, 0, async () => {
    const [{ BOARD_TEMPLATES }, { matchesQuery }] = await Promise.all([
      import('./board-templates.gallery'),
      import('./template-gallery'),
    ]);
    return (query) => BOARD_TEMPLATES.filter((template) => matchesQuery(template, query)).length;
  });
  protected readonly state = computed(() => this.filters.state({ query: this.query().trim() }));
  protected readonly label = computed(() =>
    foundLabel(this.count(), 'готову дошку', 'готові дошки', 'готових дошок'),
  );
}
