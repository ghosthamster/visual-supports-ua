import {
  ChangeDetectionStrategy,
  Component,
  inject,
  input,
  linkedSignal,
  signal,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { ARASAAC_ATTRIBUTION } from '../../core/models';
import { OWN_COPY } from '../../core/own-copy-focus';
import { FROM_READY_PAGE } from '../../core/ready-page';
import { saveErrorMessage } from '../../core/storage-errors';

export interface PreviewCard {
  src: string;
  label: string;
  /** Its place: a day, «Спочатку», «Рівень 2». */
  place?: string;
  text?: string;
  /** The colour of a scale's level. */
  color?: string;
}

export interface PreviewLink {
  path: string;
  title: string;
}

/** How many other ready things are offered below the cards. */
const OTHERS = 6;

/** The ones after this one, starting over at the end, so every page is linked from others. */
export function othersAfter<T extends { id: string }>(all: readonly T[], id: string | null): T[] {
  const at = all.findIndex((item) => item.id === id);
  return Array.from({ length: OTHERS }, (_, i) => all[(at + 1 + i) % all.length]);
}

/** A ready board, scale or topic to look at before making a copy; `found` is false for a wrong id. */
@Component({
  selector: 'app-ready-preview',
  imports: [RouterLink],
  templateUrl: './ready-preview.html',
  styleUrls: ['./controls.scss', './ready-preview.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ReadyPreview {
  readonly back = input.required<PreviewLink>();
  readonly found = input.required<boolean>();
  readonly heading = input('');
  readonly summary = input('');
  readonly use = input('');
  readonly cards = input<readonly PreviewCard[]>([]);
  readonly othersTitle = input.required<string>();
  readonly others = input.required<readonly PreviewLink[]>();
  /** The address of its show mode without a copy, for the kinds that have one. */
  readonly show = input<string>();
  /** Stores the copy and returns the address of its editor. */
  readonly make = input.required<() => Promise<string[]>>();

  private readonly router = inject(Router);
  protected readonly fromHere = { [FROM_READY_PAGE]: true };
  protected readonly attribution = ARASAAC_ATTRIBUTION;
  protected readonly creating = signal(false);
  /** Belongs to the item shown: «Інші…» opens another one in this same component. */
  protected readonly error = linkedSignal({ source: this.heading, computation: () => '' });

  protected hide(event: Event): void {
    (event.target as HTMLElement).style.visibility = 'hidden';
  }

  protected async create(): Promise<void> {
    if (this.creating()) return;
    const url = this.router.url;
    this.creating.set(true);
    this.error.set('');
    try {
      const editor = await this.make()();
      // The teacher may have gone elsewhere while the pictures were being saved.
      if (this.router.url === url) await this.router.navigate(editor, { info: OWN_COPY });
    } catch (error) {
      if (this.router.url === url)
        this.error.set(saveErrorMessage(error, 'Не вдалося створити копію. Спробуйте ще раз.'));
    } finally {
      this.creating.set(false);
    }
  }
}
