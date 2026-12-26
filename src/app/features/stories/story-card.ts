import {
  afterNextRender,
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  Injector,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import type { ChildProfile, Story } from '../../core/models';
import { rememberRemovalFocus, swallowClicksBriefly } from '../../core/removal-focus';
import { swallowTapBurst } from '../../core/repeated-tap';
import { titleWithChild } from '../../core/services/record-utils';
import { RemovalStatus } from '../../core/services/removal-status';
import { StoryRepository } from '../../core/services/story-repository';
import { createStoryTile } from '../kid-home/kid-home-config';
import { KidHomeStore } from '../kid-home/kid-home-store';
import { PreviewSymbol } from '../library/preview-symbol';
import { type CopiesFor, copyMadeText, CopyForDialog } from '../child-profile/copy-for-dialog';
import { ShareDialog } from '../share/share-dialog';
import { pageCountLabel } from './story-pages';
import { saveErrorMessage } from '../../core/storage-errors';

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
  imports: [CopyForDialog, RouterLink, PreviewSymbol, ShareDialog],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './story-card.html',
  styleUrls: ['../library/controls.scss', '../library/board-card.scss'],
})
export class StoryCard {
  private readonly repo = inject(StoryRepository);
  private readonly kidHome = inject(KidHomeStore);
  readonly story = input.required<Story>();
  readonly profiles = input<readonly ChildProfile[]>([]);
  protected readonly profileName = computed(
    () => this.profiles().find(({ id }) => id === this.story().childProfileId)?.displayName,
  );
  /** Copies for several children have one title: links, questions and messages say whose it is. */
  protected readonly name = computed(() =>
    titleWithChild(this.story().title, this.story(), this.profiles()),
  );
  readonly now = input.required<number>();
  private readonly status = inject(RemovalStatus);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly pagesBadge = computed(() => pageCountLabel(this.story().pages.length));
  protected readonly changed = computed(() => relativeTime(this.story().updatedAt - this.now()));
  protected readonly symbols = computed(() => {
    const ids = this.story()
      .pages.flatMap((page) => page.symbolIds)
      .filter(Boolean);
    const unique = [...new Set(ids)];
    return Array.from(
      { length: Math.min(4, Math.max(1, unique.length)) },
      (_, i) => unique[i] ?? null,
    );
  });

  protected readonly editing = signal(false);
  protected readonly more = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal('');

  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly menuButton = viewChild<ElementRef<HTMLButtonElement>>('menuButton');
  private readonly copyFor = viewChild(CopyForDialog);
  private readonly title = viewChild<ElementRef<HTMLInputElement>>('title');

  constructor() {
    afterRenderEffect(() => {
      const input = this.title()?.nativeElement;
      input?.focus();
      input?.select();
    });
  }

  /** With child profiles the copy may be for another child; without them it is made at once. */
  protected startCopy(tap: Event): void {
    if (this.busy()) return;
    // The menu closes, or the dialog opens, under the finger: the second tap of a double tap must
    // not reach what lies there.
    swallowTapBurst(document, tap);
    const copyFor = this.copyFor();
    if (copyFor) copyFor.open();
    else void this.act('duplicate');
  }

  /**
   * `dialog` is the confirm dialog of a delete: it stays open (its button disabled) until the
   * delete is done, so a double click cannot reach what lies under it.
   */
  protected async act(
    action: 'duplicate' | 'rename' | 'delete',
    title = '',
    dialog?: HTMLDialogElement,
    copiesFor?: CopiesFor,
  ): Promise<void> {
    if (this.busy()) return;
    this.error.set('');
    const { id } = this.story();
    const name = this.name();
    const restoreFocus =
      action === 'delete'
        ? rememberRemovalFocus(this.host.nativeElement, 'app-story-card', '#saved-stories')
        : undefined;
    // The page that is showing the status line now; a late message must not reach another page.
    const statusOwner = this.status.owner();
    let deleted = false;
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
        if (action === 'delete') {
          const keepTile = this.kidHome.keepTile(createStoryTile(id).id);
          const undo = keepTile(await this.repo.delete(id));
          deleted = true;
          this.status.announce(`Історію «${name}» видалено.`, statusOwner, undo);
        } else {
          await this.repo.duplicateForEach(id, copiesFor ?? [undefined]);
          this.status.note(
            copyMadeText('історії', this.story(), this.profiles(), copiesFor),
            statusOwner,
          );
        }
      }
      this.more.set(false);
      if (!deleted) this.focusMenuButton();
    } catch (error) {
      this.error.set(saveErrorMessage(error, 'Не вдалося зберегти зміни. Спробуйте ще раз.'));
    } finally {
      this.busy.set(false);
      dialog?.close();
      if (deleted) {
        // A second click of a double click must not reach the page under the closing dialog.
        swallowClicksBriefly();
        restoreFocus?.();
      }
    }
  }

  /** The menu or the rename form has closed with the focused control in it. */
  private focusMenuButton(): void {
    if (this.destroyRef.destroyed) return;
    afterNextRender(
      () => {
        if (document.activeElement === document.body) this.menuButton()?.nativeElement.focus();
      },
      { injector: this.injector },
    );
  }
}
