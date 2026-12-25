import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  Injector,
  input,
  type OnDestroy,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { HAIR_OPTIONS, SKIN_OPTIONS, type SymbolRecord } from '../../core/models';
import { PhotoService } from '../../core/services/photo.service';
import { pictogramId, SymbolLibraryService } from '../../core/services/symbol-library.service';
import {
  type SymbolSearchResult,
  SymbolSearchService,
} from '../../core/services/symbol-search.service';
import { SettingsService } from '../../core/services/settings.service';
import { checkPhoto } from './photo-check';
import { SymbolImage } from './symbol-image';
import { SymbolTile } from './symbol-tile';
import { HAIR_LABELS, SKIN_LABELS } from './symbol-options';
import { saveErrorMessage } from '../../core/storage-errors';
import { announceText, clearAnnouncement } from '../../core/announce';

export type PickerTab = 'search' | 'recent' | 'favourites' | 'photos';

type Pending =
  | { kind: 'pick'; pick: SymbolSearchResult }
  | { kind: 'saved'; record: SymbolRecord }
  | { kind: 'photo'; file: File; previewUrl: string };

export const SEARCH_DEBOUNCE_MS = 250;
/** How long the teacher must have stopped typing, after the answer, before it is read aloud. */
const FOUND_DELAY_MS = 700;
const RECENT_LIMIT = 30;

function messageOf(error: unknown): string {
  return saveErrorMessage(error, 'Щось пішло не так. Спробуйте ще раз.');
}

/**
 * Modal symbol picker. Place `<app-symbol-picker (picked)="..." />` once on a page, grab it with
 * `viewChild(SymbolPicker)` and call `open()`. The `picked` output emits the record after it has
 * been saved in the local library (and the label confirmed by the teacher).
 */
@Component({
  selector: 'app-symbol-picker',
  imports: [SymbolImage, SymbolTile],
  templateUrl: './symbol-picker.html',
  styleUrl: './symbol-picker.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SymbolPicker implements OnDestroy {
  private readonly searchService = inject(SymbolSearchService);
  private readonly library = inject(SymbolLibraryService);
  private readonly photos = inject(PhotoService);
  private readonly settings = inject(SettingsService);
  private readonly injector = inject(Injector);

  readonly heading = input('Вибір символу');
  /** The button that takes the picture, where it does not simply add one. */
  readonly action = input('');
  /** The label a new photo starts with. */
  readonly photoLabel = input('');

  /** Emits once the chosen symbol is saved locally. The dialog closes right after. */
  readonly picked = output<SymbolRecord>();
  /** Emits whenever the dialog closes, whether or not something was picked. */
  readonly closed = output<void>();

  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly panel = viewChild<ElementRef<HTMLElement>>('panel');
  private readonly queryInput = viewChild<ElementRef<HTMLInputElement>>('queryInput');
  private readonly labelInput = viewChild<ElementRef<HTMLInputElement>>('labelInput');

  protected readonly tabs: { id: PickerTab; label: string }[] = [
    { id: 'search', label: 'Пошук' },
    { id: 'recent', label: 'Нещодавні' },
    { id: 'favourites', label: 'Улюблені' },
    { id: 'photos', label: 'Мої фото' },
  ];
  protected readonly skinOptions = SKIN_OPTIONS.map((value) => ({
    value,
    label: SKIN_LABELS[value],
  }));
  protected readonly hairOptions = HAIR_OPTIONS.map((value) => ({
    value,
    label: HAIR_LABELS[value],
  }));
  protected readonly examples = ['мити руки', 'їсти', 'туалет', 'школа'];

  protected readonly tab = signal<PickerTab>('search');
  protected readonly query = signal('');
  protected readonly skin = signal('');
  protected readonly hair = signal('');
  protected readonly results = signal<SymbolSearchResult[]>([]);
  protected readonly partial = signal(false);
  protected readonly searching = signal(false);
  protected readonly searched = signal(false);
  protected readonly searchError = signal('');
  /** What a search found, for a screen reader. */
  protected readonly found = signal('');
  protected readonly records = signal<SymbolRecord[]>([]);
  protected readonly recordsLoaded = signal(false);

  protected readonly pending = signal<Pending | null>(null);
  protected readonly label = signal('');
  protected readonly favourite = signal(false);
  protected readonly busy = signal(false);
  /**
   * The dialog cannot be left while a photo or a rename is being written: that takes a moment and
   * cannot be undone. Downloading a pictogram can take long, so leaving it cancels the download.
   */
  protected readonly locked = computed(() => this.busy() && this.pending()?.kind !== 'pick');
  protected readonly error = signal('');
  /** True while a chosen photo is being checked, before the confirm step. */
  protected readonly checking = signal(false);
  /** Set when the preview <img> in the confirm step could not be shown. */
  protected readonly previewError = signal('');

  protected readonly pendingUrl = computed(() => {
    const pending = this.pending();
    if (pending?.kind === 'pick') return pending.pick.imageUrl;
    return pending?.kind === 'photo' ? pending.previewUrl : '';
  });
  protected readonly pendingRecord = computed(() => {
    const pending = this.pending();
    return pending?.kind === 'saved' ? pending.record : null;
  });
  protected readonly isPhoto = computed(() => this.pending()?.kind === 'photo');

  private timer: ReturnType<typeof setTimeout> | undefined;
  private foundTimer: ReturnType<typeof setTimeout> | undefined;
  private controller: AbortController | undefined;
  /** The save in progress; aborted when the teacher leaves it. */
  private saving: AbortController | undefined;
  private opener: HTMLElement | null = null;
  private loadToken = 0;
  /** True from open() until the matching close has been handled. */
  private active = false;
  /**
   * Bumped whenever the dialog opens or closes. A save started in one session must not touch
   * the next one, so every continuation after an await compares against it.
   */
  private session = 0;
  /** Bumped by every new choice, tab change, Back and close, so a late lookup is dropped. */
  private selection = 0;
  /** Key of the tile that opened the confirm step, to put focus back on Back. */
  private chosenKey: string | null = null;

  /**
   * Opens the modal, on the search tab unless another is asked for (e.g. «Мої фото» to choose a
   * photo). Focus returns to the opener on close.
   */
  async open(initialTab: PickerTab = 'search'): Promise<void> {
    const dialog = this.dialog().nativeElement;
    if (dialog.open) return;
    this.opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.reset();
    this.active = true;
    const session = this.session;
    dialog.showModal();
    if (initialTab === 'search') this.focusAfterRender(this.queryInput);
    else {
      void this.selectTab(initialTab, false);
      dialog.querySelector<HTMLElement>('#picker-tab-' + initialTab)?.focus();
    }
    try {
      const { skin, hair } = await this.settings.load();
      if (session !== this.session) return;
      this.skin.set(skin ?? '');
      this.hair.set(hair ?? '');
    } catch {
      // Defaults are fine when settings cannot be read.
    }
  }

  /**
   * Closes the dialog and drops anything still in flight: a download is cancelled, and the result
   * of any other save is abandoned (it is not emitted).
   */
  close(): void {
    const dialog = this.dialog().nativeElement;
    if (dialog.open) dialog.close();
    this.finishClose();
  }

  ngOnDestroy(): void {
    this.session++;
    this.selection++;
    this.cancelSearch();
    this.cancelSave();
    this.revokePreview();
  }

  // --- dialog events ---------------------------------------------------------------------

  protected onCancel(event: Event): void {
    // Escape steps back from the confirm step first (that cancels a download), and only then closes
    // the dialog.
    if (this.locked()) {
      event.preventDefault();
    } else if (this.pending()) {
      event.preventDefault();
      this.back();
    }
  }

  protected onClosed(): void {
    // Browsers fire `close` as a queued task. If the dialog has been reopened in the meantime
    // this event belongs to the previous session and must not reset the new one.
    if (this.dialog().nativeElement.open) return;
    this.finishClose();
  }

  private finishClose(): void {
    if (!this.active) return;
    this.active = false;
    this.reset();
    this.opener?.focus();
    this.opener = null;
    this.closed.emit();
  }

  // --- tabs ------------------------------------------------------------------------------

  protected async selectTab(tab: PickerTab, moveFocus = true): Promise<void> {
    // Taken before the Search early return so a slow load from another tab cannot land here.
    const token = ++this.loadToken;
    this.selection++;
    this.tab.set(tab);
    this.error.set('');
    this.records.set([]);
    this.recordsLoaded.set(false);
    if (tab === 'search') {
      if (moveFocus) this.focusAfterRender(this.queryInput);
      return;
    }
    try {
      const records =
        tab === 'recent'
          ? await this.library.recent(RECENT_LIMIT)
          : tab === 'favourites'
            ? await this.library.favourites()
            : await this.library.photos();
      if (token !== this.loadToken) return;
      this.records.set(
        tab === 'photos'
          ? [...records].sort((a, b) => (b.lastUsedAt ?? 0) - (a.lastUsedAt ?? 0))
          : records,
      );
    } catch (error) {
      if (token === this.loadToken) this.error.set(messageOf(error));
    } finally {
      if (token === this.loadToken) this.recordsLoaded.set(true);
    }
  }

  protected onTabKeydown(event: KeyboardEvent): void {
    const last = this.tabs.length - 1;
    const index = this.tabs.findIndex((tab) => tab.id === this.tab());
    let next: number;
    switch (event.key) {
      case 'ArrowRight':
        next = index === last ? 0 : index + 1;
        break;
      case 'ArrowLeft':
        next = index === 0 ? last : index - 1;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = last;
        break;
      default:
        return;
    }
    event.preventDefault();
    const target = this.tabs[next];
    // Focus stays on the tab: moving it into the panel would break arrow-key navigation.
    void this.selectTab(target.id, false);
    this.dialog()
      .nativeElement.querySelector<HTMLElement>('#picker-tab-' + target.id)
      ?.focus();
  }

  // --- search ----------------------------------------------------------------------------

  protected onQueryInput(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.query.set(value);
    clearTimeout(this.timer);
    // Drop the in-flight lookup right away: its answer is for an older query.
    this.controller?.abort();
    this.controller = undefined;
    if (!value.trim()) {
      this.clearResults();
      return;
    }
    this.beginSearch();
    this.timer = setTimeout(() => void this.runSearch(FOUND_DELAY_MS), SEARCH_DEBOUNCE_MS);
  }

  protected searchNow(): void {
    clearTimeout(this.timer);
    if (this.query().trim()) void this.runSearch();
  }

  protected useExample(text: string): void {
    this.query.set(text);
    this.searchAgain();
  }

  /** The pressed button goes away. Not to the field: on a phone the keyboard would hide the pictures. */
  protected searchAgain(): void {
    this.searchNow();
    this.panel()?.nativeElement.focus({ preventScroll: true });
  }

  /** From «Нічого не знайдено», which goes away with its button. */
  protected showPhotos(): void {
    void this.selectTab('photos');
    afterNextRender(
      () => this.dialog().nativeElement.querySelector<HTMLElement>('.upload button')?.focus(),
      { injector: this.injector },
    );
  }

  protected onSkin(event: Event): void {
    this.skin.set((event.target as HTMLSelectElement).value);
    this.searchNow();
  }

  protected onHair(event: Event): void {
    this.hair.set((event.target as HTMLSelectElement).value);
    this.searchNow();
  }

  private async runSearch(sayAfter = 0): Promise<void> {
    const text = this.query().trim();
    if (!text) return;
    this.controller?.abort();
    const controller = new AbortController();
    this.controller = controller;
    this.beginSearch();
    try {
      const response = await this.searchService.search(text, controller.signal, {
        skin: (this.skin() || undefined) as (typeof SKIN_OPTIONS)[number] | undefined,
        hair: (this.hair() || undefined) as (typeof HAIR_OPTIONS)[number] | undefined,
      });
      if (controller.signal.aborted) return;
      this.results.set(response.results);
      this.partial.set(response.partial);
      this.searched.set(true);
      this.sayFound(response.results.length, response.partial, sayAfter);
    } catch {
      if (controller.signal.aborted) return;
      this.results.set([]);
      this.partial.set(false);
      this.searched.set(true);
      this.searchError.set('Не вдалося виконати пошук. Спробуйте ще раз.');
    } finally {
      if (this.controller === controller) {
        this.controller = undefined;
        this.searching.set(false);
      }
    }
  }

  /** While the teacher types, only once they pause: not a number for every letter. */
  private sayFound(count: number, partial: boolean, delay: number): void {
    const text = [
      count ? `Знайдено символів: ${count}` : partial ? '' : 'Нічого не знайдено',
      partial ? 'Не вдалося завантажити всі результати пошуку.' : '',
    ]
      .filter(Boolean)
      .join('. ');
    this.foundTimer = setTimeout(() => {
      // Not over another tab or the chosen picture: the teacher has moved on.
      if (this.tab() === 'search' && !this.pending()) announceText(this.found, text);
    }, delay);
  }

  private clearFound(): void {
    clearTimeout(this.foundTimer);
    clearAnnouncement(this.found);
  }

  /** Old tiles answer an older question: drop them at once and show the loading line. */
  private beginSearch(): void {
    this.clearFound();
    this.results.set([]);
    this.partial.set(false);
    this.searchError.set('');
    this.searching.set(true);
  }

  private clearResults(): void {
    this.clearFound();
    this.results.set([]);
    this.partial.set(false);
    this.searched.set(false);
    this.searching.set(false);
    this.searchError.set('');
  }

  private cancelSearch(): void {
    clearTimeout(this.timer);
    this.clearFound();
    this.controller?.abort();
    this.controller = undefined;
  }

  // --- choosing --------------------------------------------------------------------------

  protected async choosePick(pick: SymbolSearchResult): Promise<void> {
    const selection = ++this.selection;
    // A symbol saved before keeps the teacher's own label and star.
    let existing: SymbolRecord | undefined;
    try {
      existing = await this.library.get(pictogramId(pick));
    } catch {
      existing = undefined;
    }
    // The teacher moved on (another tab, Back, a newer choice or close) while this was pending.
    if (selection !== this.selection) return;
    this.startConfirm(
      { kind: 'pick', pick },
      existing?.labelUk ?? pick.labelUk,
      !!existing?.favourite,
      'search:' + pick.arasaacId,
    );
  }

  protected chooseRecord(record: SymbolRecord): void {
    this.startConfirm(
      { kind: 'saved', record },
      record.labelUk,
      !!record.favourite,
      'record:' + record.id,
    );
  }

  protected async onFile(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    const selection = ++this.selection;
    this.error.set('');
    this.checking.set(true);
    let problem: string | null;
    try {
      problem = await checkPhoto(file);
    } finally {
      if (selection === this.selection) this.checking.set(false);
    }
    if (selection !== this.selection) return;
    if (problem) {
      this.error.set(problem);
      return;
    }
    this.startConfirm(
      { kind: 'photo', file, previewUrl: URL.createObjectURL(file) },
      this.photoLabel(),
      false,
    );
  }

  protected onPreviewError(): void {
    const photo = this.pending()?.kind === 'photo';
    this.previewError.set(
      photo
        ? 'Не вдалося показати це фото. Оберіть інше фото (JPEG або PNG).'
        : 'Не вдалося завантажити картинку. Перевірте з’єднання з інтернетом.',
    );
  }

  private startConfirm(pending: Pending, label: string, favourite: boolean, key?: string): void {
    this.selection++;
    this.revokePreview();
    this.error.set('');
    this.previewError.set('');
    this.chosenKey = key ?? null;
    this.label.set(label);
    this.favourite.set(favourite);
    this.pending.set(pending);
    this.focusAfterRender(this.labelInput);
  }

  protected back(): void {
    if (this.locked()) return;
    this.cancelSave();
    this.selection++;
    this.revokePreview();
    this.pending.set(null);
    this.error.set('');
    this.previewError.set('');
    const key = this.chosenKey;
    this.chosenKey = null;
    afterNextRender(() => this.restoreFocus(key), { injector: this.injector });
  }

  protected onLabel(event: Event): void {
    this.label.set((event.target as HTMLInputElement).value);
    this.error.set('');
  }

  protected toggleFavourite(): void {
    if (this.busy()) return;
    this.favourite.update((value) => !value);
  }

  protected async confirm(): Promise<void> {
    const pending = this.pending();
    if (!pending || this.busy()) return;
    if (pending.kind === 'photo' && this.previewError()) return;
    const label = this.label().trim();
    if (!label) {
      this.error.set('Введіть підпис, щоб додати символ.');
      this.labelInput()?.nativeElement.focus();
      return;
    }
    // Everything the save needs is read now: the form may be reset before the awaits finish.
    const save = new AbortController();
    this.saving = save;
    const wantFavourite = this.favourite();
    this.busy.set(true);
    this.error.set('');
    try {
      let record: SymbolRecord;
      if (pending.kind === 'pick') {
        record = await this.library.save(pending.pick, label, save.signal);
      } else if (pending.kind === 'photo') {
        record = await this.photos.add(pending.file, label);
      } else {
        record = { ...pending.record, labelUk: label, lastUsedAt: Date.now() };
        if (label !== pending.record.labelUk) {
          await this.library.rename(record.id, label);
          if (save.signal.aborted) return;
        }
        await this.library.touch(record.id);
      }
      if (save.signal.aborted) return;
      if (wantFavourite !== !!record.favourite) {
        await this.library.toggleFavourite(record.id);
        if (save.signal.aborted) return;
        record = { ...record, favourite: wantFavourite };
      }
      this.picked.emit(record);
      this.close();
    } catch (error) {
      if (!save.signal.aborted) this.error.set(messageOf(error));
    } finally {
      if (!save.signal.aborted) this.busy.set(false);
    }
  }

  // --- helpers ---------------------------------------------------------------------------

  private cancelSave(): void {
    this.saving?.abort();
    this.saving = undefined;
    this.busy.set(false);
  }

  private reset(): void {
    this.session++;
    this.selection++;
    this.cancelSearch();
    this.cancelSave();
    this.revokePreview();
    this.loadToken++;
    this.chosenKey = null;
    this.checking.set(false);
    this.previewError.set('');
    this.tab.set('search');
    this.query.set('');
    this.clearResults();
    this.records.set([]);
    this.recordsLoaded.set(false);
    this.pending.set(null);
    this.label.set('');
    this.favourite.set(false);
    this.error.set('');
  }

  private revokePreview(): void {
    const pending = this.pending();
    if (pending?.kind === 'photo') URL.revokeObjectURL(pending.previewUrl);
  }

  private focusAfterRender(target: (() => ElementRef<HTMLInputElement> | undefined) | undefined) {
    if (!target) return;
    afterNextRender(() => target()?.nativeElement.focus(), { injector: this.injector });
  }

  /** After Back: the tile that was chosen, else the first tile, else the panel's first control. */
  private restoreFocus(key: string | null): void {
    const root = this.dialog().nativeElement;
    const chosen = [...root.querySelectorAll<HTMLElement>('[data-tile]')].find(
      (tile) => tile.dataset['tile'] === key,
    );
    const tile = (chosen ?? root).querySelector<HTMLElement>(
      chosen ? 'button' : 'app-symbol-tile button',
    );
    if (tile) tile.focus();
    else if (this.tab() === 'search') this.queryInput()?.nativeElement.focus();
    else root.querySelector<HTMLElement>('.upload button, [role=tab][aria-selected=true]')?.focus();
  }
}
