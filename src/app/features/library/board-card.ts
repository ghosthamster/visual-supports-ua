import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  Injector,
  input,
  linkedSignal,
  output,
  signal,
  viewChild,
  afterRenderEffect,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import type { Board, ChildProfile } from '../../core/models';
import { rememberRemovalFocus, swallowClicksBriefly } from '../../core/removal-focus';
import { swallowTapBurst } from '../../core/repeated-tap';
import { titleWithChild } from '../../core/services/record-utils';
import { RemovalStatus } from '../../core/services/removal-status';
import { BoardRepository } from '../../core/services/board-repository';
import { createBoardTile } from '../kid-home/kid-home-config';
import { KidHomeStore } from '../kid-home/kid-home-store';
import { type CopiesFor, copyMadeText, CopyForDialog } from '../child-profile/copy-for-dialog';
import { ShareDialog } from '../share/share-dialog';
import { PreviewSymbol } from './preview-symbol';
import { isCancelled, hasPlanChange } from '../../core/plan-change';
import { templates } from './templates';
import { saveErrorMessage } from '../../core/storage-errors';

const relative = new Intl.RelativeTimeFormat('uk', { numeric: 'auto' });

function relativeTime(ms: number) {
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
  selector: 'app-board-card',
  imports: [CopyForDialog, RouterLink, PreviewSymbol, ShareDialog],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './board-card.html',
  styleUrls: ['./controls.scss', './board-card.scss'],
})
export class BoardCard {
  private readonly repo = inject(BoardRepository);
  private readonly kidHome = inject(KidHomeStore);
  readonly board = input.required<Board>();
  readonly profiles = input<readonly ChildProfile[]>([]);
  protected readonly profileName = computed(
    () => this.profiles().find(({ id }) => id === this.board().childProfileId)?.displayName,
  );
  /** Copies for several children have one title: links, questions and messages say whose it is. */
  protected readonly name = computed(() =>
    titleWithChild(this.board().title, this.board(), this.profiles()),
  );
  /** The card words a search found, when the title does not show why the board is here. */
  readonly foundWords = input('');
  readonly now = input.required<number>();
  private readonly status = inject(RemovalStatus);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly type = computed(
    () => templates.find((t) => t.type === this.board().type)?.title,
  );
  protected readonly changed = computed(() => relativeTime(this.board().updatedAt - this.now()));
  protected readonly symbols = computed(() => {
    const { items, reward } = this.board();
    const shown = [...items, reward].flatMap((item) =>
      item?.symbolId ? [{ id: item.symbolId, cancelled: isCancelled(item) }] : [],
    );
    return Array.from(
      { length: Math.min(4, Math.max(1, items.length, shown.length)) },
      (_, i) => shown[i] ?? { id: null, cancelled: false },
    );
  });
  /** The teacher ticks boards to print together: the whole card is one checkbox. */
  readonly choosing = input(false);
  readonly chosen = input(false);
  readonly chosenChange = output<void>();
  // An open form or menu closes when the choosing starts.
  protected readonly editing = linkedSignal({ source: this.choosing, computation: () => false });
  protected readonly more = linkedSignal({ source: this.choosing, computation: () => false });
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
  ) {
    if (this.busy()) return;
    this.error.set('');
    const { id } = this.board();
    const name = this.name();
    const restoreFocus =
      action === 'delete'
        ? rememberRemovalFocus(this.host.nativeElement, 'app-board-card', '#saved')
        : undefined;
    // The page that is showing the status line now; a late message must not reach another page.
    const statusOwner = this.status.owner();
    let deleted = false;
    this.busy.set(true);
    try {
      if (action === 'rename') {
        if (!title.trim()) {
          this.error.set('Введіть назву дошки.');
          return;
        }
        await this.repo.rename(id, title.trim());
        this.editing.set(false);
      } else {
        if (action === 'delete') {
          const keepTile = this.kidHome.keepTile(createBoardTile(id).id);
          const undo = keepTile(await this.repo.delete(id));
          deleted = true;
          this.status.announce(`Дошку «${name}» видалено.`, statusOwner, undo);
        } else {
          await this.repo.duplicateForEach(id, copiesFor ?? [undefined]);
          this.status.note(
            copyMadeText('дошки', this.board(), this.profiles(), copiesFor) +
              (hasPlanChange(this.board().items)
                ? ` У ${(copiesFor?.length ?? 1) > 1 ? 'копіях' : 'копії'} звичайний план, без змін.`
                : ''),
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
