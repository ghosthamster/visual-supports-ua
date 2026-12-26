import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { readyFinds } from '../../core/ready-finds';
import type { Topic } from './topics';

/** So many topics are named in the link. */
const NAMED = 3;

/** The ready communication boards that a search among the teacher's own boards could mean. */
@Component({
  selector: 'app-ready-topics-link',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: '../library/controls.scss',
  template: `
    <p role="status">
      @if (only(); as topic) {
        <a [routerLink]="['/talk/ready', topic.id]">Готова дошка спілкування «{{ topic.title }}»</a>
      } @else if (topics().length) {
        <a routerLink="/talk">{{ label() }}</a>
      }
    </p>
  `,
})
export class ReadyTopicsLink {
  readonly query = input.required<string>();

  protected readonly topics = readyFinds<readonly Topic[]>(
    this.query,
    [],
    async () => (await import('./topic-search')).searchTopics,
  );
  /** One topic opens at once; /talk has no search to find several again, but shows them all. */
  protected readonly only = computed(() =>
    this.topics().length === 1 ? this.topics()[0] : undefined,
  );
  /** With their names, by which they are found there: a number alone would not match that page. */
  protected readonly label = computed(() => {
    const names = this.topics()
      .slice(0, NAMED)
      .map(({ title }) => `«${title}»`)
      .join(', ');
    const more = this.topics().length - NAMED;
    return `Готові дошки спілкування: ${names}${more > 0 ? ` та ще ${more}` : ''}`;
  });
}
