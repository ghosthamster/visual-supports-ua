import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  Injector,
  signal,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import type { SymbolRecord } from '../../core/models';
import { rememberRemovalFocus, swallowClicksBriefly } from '../../core/removal-focus';
import { RemovalStatus } from '../../core/services/removal-status';
import {
  type PictureUsage,
  SymbolInUseError,
  SymbolLibraryService,
  type UndoPictureDelete,
} from '../../core/services/symbol-library.service';
import { forEachOwner, type SymbolUsage } from '../../core/services/symbol-owners';
import { UndoOffer } from '../../core/undo-offer';
import { ReplacePicture } from './replace-picture';
import { SymbolImage } from './symbol-image';
import { SymbolPicker } from './symbol-picker';
import { lossLines, usageLines, usageText } from './symbol-usage-text';

export type LibraryFilter = 'all' | 'favourites' | 'photos';

function messageOf(error: unknown): string {
  return error instanceof Error && error.message
    ? error.message
    : 'Щось пішло не так. Спробуйте ще раз.';
}

const NO_USAGE: SymbolUsage = forEachOwner(() => []);

/** What the offer says after it was taken, when the picture is not everywhere again. */
function undoText({ skipped }: Awaited<ReturnType<UndoPictureDelete>>): true | string {
  return skipped
    ? `Картинку повернуто сюди, але не в матеріали, які ви потім змінили або видалили: ${skipped}.`
    : true;
}

/** «Мої символи»: manage the saved library (rename, favourite, replace, delete). */
@Component({
  selector: 'app-symbols-page',
  imports: [RouterLink, ReplacePicture, SymbolImage, SymbolPicker, UndoOffer],
  templateUrl: './symbols-page.html',
  styleUrl: './symbols-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SymbolsPage {
  private readonly library = inject(SymbolLibraryService);
  private readonly removalStatus = inject(RemovalStatus);
  private readonly injector = inject(Injector);
  private readonly deleteDialog = viewChild.required<ElementRef<HTMLDialogElement>>('deleteDialog');
  protected readonly picker = viewChild.required(SymbolPicker);
  private readonly replacePicture = viewChild.required(ReplacePicture);
  /** The picture whose replacement is being picked. */
  protected readonly replacing = signal<SymbolRecord | null>(null);

  protected readonly filters: { id: LibraryFilter; label: string }[] = [
    { id: 'all', label: 'Усі' },
    { id: 'favourites', label: 'Улюблені' },
    { id: 'photos', label: 'Фото' },
  ];
  protected readonly all = signal<SymbolRecord[]>([]);
  protected readonly loaded = signal(false);
  protected readonly filter = signal<LibraryFilter>('all');
  protected readonly editingId = signal<string | null>(null);
  protected readonly editLabel = signal('');
  protected readonly toDelete = signal<SymbolRecord | null>(null);
  /** Each delete request gets an id, so a late `close` event can't clear a newer request. */
  private deleteRequest = 0;
  private shownDeleteRequest = 0;
  /** The «Видалити» button of the tile being deleted: focus moves to a neighbour tile after it. */
  private deleteTrigger: EventTarget | null = null;
  protected readonly deleting = signal(false);
  private readonly usage = signal<PictureUsage | null>(null);
  protected readonly usageText = computed(() => usageText(this.usage()?.usage ?? NO_USAGE));
  protected readonly usageLines = computed(() => {
    const usage = this.usage();
    return usage ? usageLines(usage.titles, usage.places) : [];
  });
  protected readonly lossLines = computed(() => {
    const usage = this.usage();
    return usage ? lossLines(usage) : [];
  });
  protected readonly error = signal('');

  protected readonly counts = computed(() => ({
    all: this.all().length,
    favourites: this.all().filter((record) => record.favourite).length,
    photos: this.all().filter((record) => record.source === 'photo').length,
  }));
  protected readonly visible = computed(() => {
    const filter = this.filter();
    return this.all()
      .filter(
        (record) =>
          filter === 'all' ||
          (filter === 'favourites' ? record.favourite : record.source === 'photo'),
      )
      .sort((a, b) => a.labelUk.localeCompare(b.labelUk, 'uk'));
  });

  constructor() {
    void this.reload();
  }

  protected async reload(): Promise<void> {
    try {
      this.all.set(await this.library.all());
    } catch (error) {
      this.error.set(messageOf(error));
    } finally {
      this.loaded.set(true);
    }
  }

  protected setFilter(filter: LibraryFilter): void {
    this.filter.set(filter);
  }

  protected async toggleFavourite(record: SymbolRecord): Promise<void> {
    await this.run(() => this.library.toggleFavourite(record.id));
  }

  protected startRename(record: SymbolRecord): void {
    this.error.set('');
    this.editingId.set(record.id);
    this.editLabel.set(record.labelUk);
  }

  protected onEditLabel(event: Event): void {
    this.editLabel.set((event.target as HTMLInputElement).value);
  }

  protected cancelRename(): void {
    this.editingId.set(null);
    this.error.set('');
  }

  protected async saveRename(record: SymbolRecord): Promise<void> {
    if (await this.run(() => this.library.rename(record.id, this.editLabel()))) {
      this.editingId.set(null);
    }
  }

  protected async askDelete(record: SymbolRecord, event?: Event): Promise<void> {
    this.error.set('');
    this.deleteTrigger = event?.currentTarget ?? null;
    try {
      this.usage.set(await this.library.describeUsage(record.id));
    } catch (error) {
      this.error.set(messageOf(error));
      return;
    }
    const request = ++this.deleteRequest;
    this.toDelete.set(record);
    // The dialog body is rendered from toDelete(), so open it only once it exists: the browser
    // then focuses the first button inside.
    afterNextRender(
      () => {
        this.shownDeleteRequest = request;
        this.deleteDialog().nativeElement.showModal();
      },
      { injector: this.injector },
    );
  }

  /** Request ids protect the next render, and open protects the dialog once it is shown. */
  protected onDeleteDialogClosed(): void {
    if (this.deleteDialog().nativeElement.open) return;
    if (this.deleteRequest === this.shownDeleteRequest) this.toDelete.set(null);
  }

  protected closeDelete(): void {
    const dialog = this.deleteDialog().nativeElement;
    if (dialog.open) dialog.close();
    else this.toDelete.set(null);
  }

  /** Deletes the symbol, re-checking usage atomically against the confirmed snapshot. */
  protected async confirmDelete(clearReferences = false): Promise<void> {
    const record = this.toDelete();
    // A double click on the confirm button must not delete twice.
    if (!record || this.deleting()) return;
    if (this.usageText() && !clearReferences) return;
    const { boardIds, storyIds, talkBoardIds, scaleIds, passportIds, keyringSetIds, worksheetIds } =
      this.usage()?.usage ?? NO_USAGE;
    const statusOwner = this.removalStatus.owner();
    this.error.set('');
    this.deleting.set(true);
    const restoreFocus = rememberRemovalFocus(
      this.deleteTrigger,
      'li.tile',
      '.head-actions .primary',
    );
    let takeBack: UndoPictureDelete | undefined;
    try {
      try {
        takeBack = await this.library.deleteSafely(record.id, {
          confirmedBoardIds: boardIds,
          confirmedStoryIds: storyIds,
          confirmedTalkBoardIds: talkBoardIds,
          confirmedScaleIds: scaleIds,
          confirmedPassportIds: passportIds,
          confirmedKeyringSetIds: keyringSetIds,
          confirmedWorksheetIds: worksheetIds,
        });
      } catch (error) {
        if (error instanceof SymbolInUseError) {
          // Usage changed after the dialog opened; refresh the warning and keep the dialog open.
          try {
            this.usage.set(await this.library.describeUsage(record.id));
            return;
          } catch (failed) {
            this.error.set(messageOf(failed));
          }
        } else this.error.set(messageOf(error));
        this.closeDelete();
        return;
      }
      const undo = takeBack;
      await this.reload();
      this.closeDelete();
      // After the dialog: on a small screen the offer takes the focus. It also takes the place of an
      // offer to undo a replacement with this picture.
      this.removalStatus.announce(
        `Картинку «${record.labelUk}» видалено.`,
        statusOwner,
        undo && (() => this.restore(undo)),
      );
      swallowClicksBriefly();
      restoreFocus();
    } finally {
      this.deleting.set(false);
    }
  }

  private async restore(undo: UndoPictureDelete): Promise<true | string> {
    const outcome = undoText(await undo());
    await this.reload();
    return outcome;
  }

  /** «Замінити скрізь»: first the new picture, then {@link ReplacePicture} asks once. */
  protected async startReplace(record: SymbolRecord): Promise<void> {
    this.error.set('');
    try {
      if (!(await this.replacePicture().start(record))) return;
    } catch (error) {
      this.error.set(messageOf(error));
      return;
    }
    this.replacing.set(record);
    void this.picker().open();
  }

  protected onPicked(picked: SymbolRecord): void {
    const from = this.replacing();
    if (!from) return;
    this.replacePicture()
      .confirm(from, picked)
      .catch((error) => this.error.set(messageOf(error)));
  }

  /** Also after a pick, which may have stored a new picture. */
  protected onPickerClosed(): void {
    this.replacing.set(null);
    void this.reload();
  }

  /** Runs a library change, then refreshes the list. Returns false when it failed. */
  private async run(action: () => Promise<void>): Promise<boolean> {
    this.error.set('');
    try {
      await action();
    } catch (error) {
      this.error.set(messageOf(error));
      return false;
    }
    await this.reload();
    return true;
  }
}
