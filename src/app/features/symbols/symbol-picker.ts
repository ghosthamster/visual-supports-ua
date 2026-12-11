import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  Injector,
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
import { SymbolImage } from './symbol-image';
import { SymbolTile } from './symbol-tile';
import { HAIR_LABELS, SKIN_LABELS } from './symbol-options';

export type PickerTab = 'search' | 'recent' | 'favourites' | 'photos';

type Pending =
  | { kind: 'pick'; pick: SymbolSearchResult }
  | { kind: 'saved'; record: SymbolRecord }
  | { kind: 'photo'; file: File; previewUrl: string };

export const SEARCH_DEBOUNCE_MS = 250;
const RECENT_LIMIT = 30;

function messageOf(error: unknown): string {
  return error instanceof Error && error.message
    ? error.message
    : 'Щось пішло не так. Спробуйте ще раз.';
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

  /** Emits once the chosen symbol is saved locally. The dialog closes right after. */
  readonly picked = output<SymbolRecord>();
  /** Emits whenever the dialog closes, whether or not something was picked. */
  readonly closed = output<void>();

  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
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
  protected readonly records = signal<SymbolRecord[]>([]);
  protected readonly recordsLoaded = signal(false);

  protected readonly pending = signal<Pending | null>(null);
  protected readonly label = signal('');
  protected readonly favourite = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal('');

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
  private controller: AbortController | undefined;
  private opener: HTMLElement | null = null;
  private loadToken = 0;

  /** Opens the modal with a fresh search tab. Focus returns to the opener on close. */
  async open(): Promise<void> {
    const dialog = this.dialog().nativeElement;
    if (dialog.open) return;
    this.opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.reset();
    dialog.showModal();
    this.focusAfterRender(this.queryInput);
    try {
      const { skin, hair } = await this.settings.load();
      this.skin.set(skin ?? '');
      this.hair.set(hair ?? '');
    } catch {
      // Defaults are fine when settings cannot be read.
    }
  }

  close(): void {
    const dialog = this.dialog().nativeElement;
    if (dialog.open) dialog.close();
    else this.onClosed();
  }

  ngOnDestroy(): void {
    this.cancelSearch();
    this.revokePreview();
  }

  // --- dialog events ---------------------------------------------------------------------

  protected onCancel(event: Event): void {
    // Escape steps back from the confirm step first, and only then closes the dialog.
    if (this.pending()) {
      event.preventDefault();
      this.back();
    }
  }

  protected onClosed(): void {
    this.reset();
    this.opener?.focus();
    this.opener = null;
    this.closed.emit();
  }

  // --- tabs ------------------------------------------------------------------------------

  protected async selectTab(tab: PickerTab): Promise<void> {
    this.tab.set(tab);
    this.error.set('');
    this.records.set([]);
    this.recordsLoaded.set(false);
    if (tab === 'search') {
      this.focusAfterRender(this.queryInput);
      return;
    }
    const token = ++this.loadToken;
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
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const index = this.tabs.findIndex((tab) => tab.id === this.tab());
    const next = this.tabs[(index + step + this.tabs.length) % this.tabs.length];
    void this.selectTab(next.id);
    document.getElementById('picker-tab-' + next.id)?.focus();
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
    this.searching.set(true);
    this.timer = setTimeout(() => void this.runSearch(), SEARCH_DEBOUNCE_MS);
  }

  protected searchNow(): void {
    clearTimeout(this.timer);
    if (this.query().trim()) void this.runSearch();
  }

  protected useExample(text: string): void {
    this.query.set(text);
    this.searchNow();
  }

  protected onSkin(event: Event): void {
    this.skin.set((event.target as HTMLSelectElement).value);
    this.searchNow();
  }

  protected onHair(event: Event): void {
    this.hair.set((event.target as HTMLSelectElement).value);
    this.searchNow();
  }

  private async runSearch(): Promise<void> {
    const text = this.query().trim();
    if (!text) return;
    this.controller?.abort();
    const controller = new AbortController();
    this.controller = controller;
    this.searching.set(true);
    this.searchError.set('');
    try {
      const response = await this.searchService.search(text, controller.signal, {
        skin: (this.skin() || undefined) as (typeof SKIN_OPTIONS)[number] | undefined,
        hair: (this.hair() || undefined) as (typeof HAIR_OPTIONS)[number] | undefined,
      });
      if (controller.signal.aborted) return;
      this.results.set(response.results);
      this.partial.set(response.partial);
      this.searched.set(true);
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

  private clearResults(): void {
    this.results.set([]);
    this.partial.set(false);
    this.searched.set(false);
    this.searching.set(false);
    this.searchError.set('');
  }

  private cancelSearch(): void {
    clearTimeout(this.timer);
    this.controller?.abort();
    this.controller = undefined;
  }

  // --- choosing --------------------------------------------------------------------------

  protected async choosePick(pick: SymbolSearchResult): Promise<void> {
    // A symbol saved before keeps the teacher's own label and star.
    let existing: SymbolRecord | undefined;
    try {
      existing = await this.library.get(pictogramId(pick));
    } catch {
      existing = undefined;
    }
    this.startConfirm(
      { kind: 'pick', pick },
      existing?.labelUk ?? pick.labelUk,
      !!existing?.favourite,
    );
  }

  protected chooseRecord(record: SymbolRecord): void {
    this.startConfirm({ kind: 'saved', record }, record.labelUk, !!record.favourite);
  }

  protected onFile(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      this.error.set('Виберіть файл із зображенням.');
      return;
    }
    this.startConfirm({ kind: 'photo', file, previewUrl: URL.createObjectURL(file) }, '', false);
  }

  private startConfirm(pending: Pending, label: string, favourite: boolean): void {
    this.revokePreview();
    this.error.set('');
    this.label.set(label);
    this.favourite.set(favourite);
    this.pending.set(pending);
    this.focusAfterRender(this.labelInput);
  }

  protected back(): void {
    this.revokePreview();
    this.pending.set(null);
    this.error.set('');
    this.focusAfterRender(this.tab() === 'search' ? this.queryInput : undefined);
  }

  protected onLabel(event: Event): void {
    this.label.set((event.target as HTMLInputElement).value);
    this.error.set('');
  }

  protected toggleFavourite(): void {
    this.favourite.update((value) => !value);
  }

  protected async confirm(): Promise<void> {
    const pending = this.pending();
    if (!pending || this.busy()) return;
    const label = this.label().trim();
    if (!label) {
      this.error.set('Введіть підпис, щоб додати символ.');
      this.labelInput()?.nativeElement.focus();
      return;
    }
    this.busy.set(true);
    this.error.set('');
    try {
      let record: SymbolRecord;
      if (pending.kind === 'pick') {
        record = await this.library.save(pending.pick, label);
      } else if (pending.kind === 'photo') {
        record = await this.photos.add(pending.file, label);
      } else {
        record = { ...pending.record, labelUk: label, lastUsedAt: Date.now() };
        if (label !== pending.record.labelUk) await this.library.rename(record.id, label);
        await this.library.touch(record.id);
      }
      if (this.favourite() !== !!record.favourite) {
        await this.library.toggleFavourite(record.id);
        record = { ...record, favourite: this.favourite() };
      }
      this.picked.emit(record);
      this.close();
    } catch (error) {
      this.error.set(messageOf(error));
    } finally {
      this.busy.set(false);
    }
  }

  // --- helpers ---------------------------------------------------------------------------

  private reset(): void {
    this.cancelSearch();
    this.revokePreview();
    this.loadToken++;
    this.tab.set('search');
    this.query.set('');
    this.clearResults();
    this.records.set([]);
    this.recordsLoaded.set(false);
    this.pending.set(null);
    this.label.set('');
    this.favourite.set(false);
    this.busy.set(false);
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
}
