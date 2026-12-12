import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import type { Story } from '../../core/models';
import { StoryRepository } from '../../core/services/story-repository';
import { PreviewSymbol } from '../library/preview-symbol';
import { pageCountLabel } from './story-pages';

const relative = new Intl.RelativeTimeFormat('uk', { numeric: 'auto' });

function relativeTime(ms: number): string {
  for (const [unit, duration] of [
    ['year', 365],
    ['month', 30],
    ['day', 1],
    ['hour', 1 / 24],
    ['minute', 1 / 1440],
  ] as const) {
    const value = ms / (duration * 86400000);
    if (Math.abs(value) >= 1) return relative.format(Math.trunc(value), unit);
  }
  return 'щойно';
}

@Component({
  selector: 'app-story-card',
  imports: [RouterLink, PreviewSymbol],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './story-card.html',
  styleUrls: ['../library/controls.scss', '../library/board-card.scss'],
})
export class StoryCard {
  private readonly repo = inject(StoryRepository);
  readonly story = input.required<Story>();
  readonly profileName = input<string>();
  readonly now = input.required<number>();

  protected readonly pagesBadge = computed(() => pageCountLabel(this.story().pages.length));
  protected readonly changed = computed(() => relativeTime(this.story().updatedAt - this.now()));
  protected readonly symbols = computed(() => {
    const ids = this.story().pages.flatMap((page) => page.symbolIds).filter(Boolean);
    const unique = [...new Set(ids)];
    return Array.from({ length: Math.min(4, Math.max(1, unique.length)) }, (_, i) => unique[i] ?? null);
  });

  protected readonly editing = signal(false);
  protected readonly more = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal('');

  private readonly title = viewChild<ElementRef<HTMLInputElement>>('title');

  constructor() {
    afterRenderEffect(() => {
      const input = this.title()?.nativeElement;
      input?.focus();
      input?.select();
    });
  }

  protected async act(action: 'duplicate' | 'rename' | 'delete', title = ''): Promise<void> {
    if (this.busy()) return;
    this.error.set('');
    const id = this.story().id;
    this.busy.set(true);
    try {
      if (action === 'rename') {
        if (!title.trim()) {
          this.error.set('Введіть назву історії.');
          return;
        }
        await this.repo.rename(id, title.trim());
        this.editing.set(false);
      } else {
        await this.repo[action](id);
      }
      this.more.set(false);
    } catch {
      this.error.set('Не вдалося зберегти зміни. Спробуйте ще раз.');
    } finally {
      this.busy.set(false);
    }
  }
}
