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
import { BoardRepository } from '../../core/services/board-repository';
import { SymbolLibraryService } from '../../core/services/symbol-library.service';
import { SymbolImage } from './symbol-image';
import { SymbolPicker } from './symbol-picker';

export type LibraryFilter = 'all' | 'favourites' | 'photos';

function messageOf(error: unknown): string {
  return error instanceof Error && error.message
    ? error.message
    : 'Щось пішло не так. Спробуйте ще раз.';
}

/** «Мої символи»: manage the saved library (rename, favourite, delete). */
@Component({
  selector: 'app-symbols-page',
  imports: [RouterLink, SymbolImage, SymbolPicker],
  templateUrl: './symbols-page.html',
  styleUrl: './symbols-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SymbolsPage {
  private readonly library = inject(SymbolLibraryService);
  private readonly boards = inject(BoardRepository);
  private readonly injector = inject(Injector);
  private readonly deleteDialog = viewChild.required<ElementRef<HTMLDialogElement>>('deleteDialog');
  protected readonly picker = viewChild.required(SymbolPicker);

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
  /** How many boards show the symbol that is about to be deleted. */
  protected readonly usedOnBoards = signal(0);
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

  protected async askDelete(record: SymbolRecord): Promise<void> {
    this.error.set('');
    let used: number;
    try {
      used = await this.boards.countBoardsUsingSymbol(record.id);
    } catch (error) {
      this.error.set(messageOf(error));
      return;
    }
    this.usedOnBoards.set(used);
    this.toDelete.set(record);
    // The dialog body is rendered from toDelete(), so open it only once it exists: the browser
    // then focuses the first button inside.
    afterNextRender(() => this.deleteDialog().nativeElement.showModal(), {
      injector: this.injector,
    });
  }

  protected closeDelete(): void {
    const dialog = this.deleteDialog().nativeElement;
    if (dialog.open) dialog.close();
    else this.toDelete.set(null);
  }

  /** Deletes the symbol. When boards use it, `clearBoards` first removes it from them. */
  protected async confirmDelete(clearBoards = false): Promise<void> {
    const record = this.toDelete();
    if (!record) return;
    const used = this.usedOnBoards();
    // «Видалити» on a symbol that is used is not offered; guard the other path as well.
    if (used > 0 && !clearBoards) return;
    await this.run(async () => {
      if (used > 0) await this.boards.removeSymbolReferences(record.id);
      await this.library.delete(record.id);
    });
    // A failure shows on the page behind; the dialog has done its job either way.
    this.closeDelete();
  }

  /** «на 1 дошці», «на 2 дошках», «на 21 дошці». */
  protected boardsWord(count: number): string {
    return count % 10 === 1 && count % 100 !== 11 ? 'дошці' : 'дошках';
  }

  protected onPicked(): void {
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
