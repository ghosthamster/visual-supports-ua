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
import {
  SymbolInUseError,
  SymbolLibraryService,
  type SymbolUsage,
} from '../../core/services/symbol-library.service';
import { SymbolImage } from './symbol-image';
import { SymbolPicker } from './symbol-picker';

export type LibraryFilter = 'all' | 'favourites' | 'photos';

function joinList(items: string[]): string {
  if (items.length < 2) return items.join('');
  return items.slice(0, -1).join(', ') + ' та ' + items.at(-1);
}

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
  /** Each delete request gets an id, so a late `close` event can't clear a newer request. */
  private deleteRequest = 0;
  private shownDeleteRequest = 0;
  /** The «Видалити» button of the tile being deleted: focus moves to a neighbour tile after it. */
  private deleteTrigger: EventTarget | null = null;
  protected readonly deleting = signal(false);
  private readonly usage = signal<SymbolUsage>({
    boardIds: [],
    storyIds: [],
    talkBoardIds: [],
    scaleIds: [],
    passportIds: [],
    keyringSetIds: [],
  });
  protected readonly usageText = computed(() => {
    const { boardIds, storyIds, talkBoardIds, scaleIds, passportIds, keyringSetIds } = this.usage();
    const places: string[] = [];
    const sources: string[] = [];
    if (boardIds.length) {
      places.push(`на ${boardIds.length} ${this.boardsWord(boardIds.length)}`);
      sources.push('дошок');
    }
    if (storyIds.length) {
      places.push(this.storiesPhrase(storyIds.length));
      sources.push('історій');
    }
    if (talkBoardIds.length) {
      places.push(`на ${talkBoardIds.length} ${this.boardsWord(talkBoardIds.length)} спілкування`);
      sources.push('дошок спілкування');
    }
    if (scaleIds.length) {
      places.push(this.scalesPhrase(scaleIds.length));
      sources.push('шкал');
    }
    if (passportIds.length) {
      places.push(this.passportsPhrase(passportIds.length));
      sources.push('паспортів');
    }
    if (keyringSetIds.length) {
      places.push(this.keyringSetsPhrase(keyringSetIds.length));
      sources.push('наборів карток на брелок');
    }
    if (!places.length) return null;
    return { places: joinList(places), sources: joinList(sources) };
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
      this.usage.set(await this.library.findUsage(record.id));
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
    const { boardIds, storyIds, talkBoardIds, scaleIds, passportIds, keyringSetIds } = this.usage();
    this.error.set('');
    this.deleting.set(true);
    const restoreFocus = rememberRemovalFocus(
      this.deleteTrigger,
      'li.tile',
      '.head-actions .primary',
    );
    try {
      try {
        await this.library.deleteSafely(record.id, {
          confirmedBoardIds: boardIds,
          confirmedStoryIds: storyIds,
          confirmedTalkBoardIds: talkBoardIds,
          confirmedScaleIds: scaleIds,
          confirmedPassportIds: passportIds,
          confirmedKeyringSetIds: keyringSetIds,
        });
      } catch (error) {
        if (error instanceof SymbolInUseError) {
          // Usage changed after the dialog opened; refresh the warning and keep the dialog open.
          this.usage.set(error);
          return;
        }
        this.error.set(messageOf(error));
        this.closeDelete();
        return;
      }
      await this.reload();
      this.closeDelete();
      swallowClicksBriefly();
      restoreFocus();
    } finally {
      this.deleting.set(false);
    }
  }

  /** «на 1 дошці», «на 2 дошках», «на 21 дошці». */
  protected boardsWord(count: number): string {
    return count % 10 === 1 && count % 100 !== 11 ? 'дошці' : 'дошках';
  }

  /** «в 1 історії», «у 2 історіях», «у 21 історії». */
  protected storiesPhrase(count: number): string {
    const word = count % 10 === 1 && count % 100 !== 11 ? 'історії' : 'історіях';
    return `${count === 1 ? 'в' : 'у'} ${count} ${word}`;
  }

  /** «в 1 шкалі», «у 2 шкалах», «у 21 шкалі». */
  protected scalesPhrase(count: number): string {
    const word = count % 10 === 1 && count % 100 !== 11 ? 'шкалі' : 'шкалах';
    return `${count === 1 ? 'в' : 'у'} ${count} ${word}`;
  }

  /** «в 1 паспорті», «у 2 паспортах», «у 21 паспорті». */
  protected passportsPhrase(count: number): string {
    const word = count % 10 === 1 && count % 100 !== 11 ? 'паспорті' : 'паспортах';
    return `${count === 1 ? 'в' : 'у'} ${count} ${word}`;
  }

  /** «в 1 наборі карток на брелок», «у 2 наборах карток на брелок». */
  protected keyringSetsPhrase(count: number): string {
    const word = count % 10 === 1 && count % 100 !== 11 ? 'наборі' : 'наборах';
    return `${count === 1 ? 'в' : 'у'} ${count} ${word} карток на брелок`;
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
