import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  computed,
  DestroyRef,
  DOCUMENT,
  effect,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { focusOwnCopy } from '../../core/own-copy-focus';
import { backCloses } from '../../core/back-closes';
import type { SymbolRecord } from '../../core/models';
import { RecordingRepository } from '../../core/services/recording-repository';
import { SymbolLibraryService } from '../../core/services/symbol-library.service';
import { normalizeSpeechText } from '../../core/services/speech-text';
import { TalkBoardRepository } from '../../core/services/talk-board-repository';
import { VoicePrefetch } from '../../core/services/voice-prefetch.service';
import { saveErrorMessage, storageErrorMessage } from '../../core/storage-errors';
import {
  grid,
  GRID_SIZES,
  GridSize,
  newlyHidden,
  resizeCells,
  TalkBoard,
  TalkCell,
} from '../../core/talk-board';
import { VoiceRecorder } from '../recording/voice-recorder';
import { PrintHint } from '../boards/print-hint/print-hint';
import { MissingPicturesNote } from '../boards/missing-pictures';
import { SymbolCard } from '../boards/symbol-card/symbol-card';
import { FITZGERALD_KEY, getFitzgeraldSpecForGroup } from '../card-sets/card-sets.data';
import { SymbolImage } from '../symbols/symbol-image';
import { SymbolPicker } from '../symbols/symbol-picker';
import { TalkPrint } from './talk-print';
import { TalkBoardsShow } from './talk-boards-show';
import { ShareDialog } from '../share/share-dialog';

const TITLE_DEBOUNCE_MS = 400;
/** A phone, upright or on its side: the settings fold up, so the cells are near the top. */
const SMALL_SCREEN = '(max-width: 42.5rem), (max-height: 30rem)';

interface Question {
  title: string;
  text: string;
  accept: string;
  cancel: string;
}

@Component({
  selector: 'app-talk-editor',
  imports: [
    FormsModule,
    RouterLink,
    SymbolCard,
    PrintHint,
    MissingPicturesNote,
    ShareDialog,
    SymbolPicker,
    SymbolImage,
    TalkPrint,
    TalkBoardsShow,
    VoiceRecorder,
  ],
  templateUrl: './talk-editor.html',
  styleUrl: './talk.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[class.compact]': 'compact()',
    '(window:beforeunload)': 'guardUnload($event)',
    '(window:pagehide)': 'saveTyped()',
    '(document:visibilitychange)': 'onVisibilityChange()',
    '(document:keydown.escape)': 'onEscape($event)',
  },
})
export class TalkEditor {
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly repo = inject(TalkBoardRepository);
  private readonly library = inject(SymbolLibraryService);
  private readonly recordings = inject(RecordingRepository);
  private readonly voices = inject(VoicePrefetch);
  private readonly document = inject(DOCUMENT);
  private readonly destroy = inject(DestroyRef);
  private readonly picker = viewChild.required(SymbolPicker);
  protected readonly recorder = viewChild(VoiceRecorder);
  private readonly confirmDialog = viewChild<ElementRef<HTMLDialogElement>>('confirmDialog');
  protected readonly question = signal<Question | null>(null);
  private answer?: (accepted: boolean) => void;
  private saving?: Promise<void>;

  protected readonly sizes = GRID_SIZES;
  protected readonly groups = FITZGERALD_KEY;
  protected readonly color = getFitzgeraldSpecForGroup;
  protected readonly board = signal<TalkBoard | undefined>(undefined);
  protected readonly layout = computed(() => grid(this.board()?.size ?? '3×4'));
  protected readonly visible = computed(
    () => this.board()?.cells.slice(0, this.layout().count) ?? [],
  );
  protected readonly hiddenCount = computed(
    () => this.board()?.cells.slice(this.layout().count).filter(Boolean).length,
  );
  protected readonly records = signal(new Map<string, SymbolRecord>());
  protected readonly images = signal(new Map<string, string>());
  protected readonly error = signal('');
  protected readonly status = signal<'saving' | 'saved' | 'failed'>('saved');
  protected readonly showing = signal(false);
  protected readonly preview = signal(false);
  private readonly openedOnPreview = signal(false);
  /** The teacher's own choice; until then a wide grid starts in landscape. */
  protected readonly landscapeChoice = signal<boolean | undefined>(undefined);
  protected readonly landscape = computed(
    () => this.landscapeChoice() ?? this.layout().columns >= 6,
  );
  protected readonly cuts = signal(false);
  protected readonly index = signal(0);
  protected readonly draft = signal<TalkCell | null>(null);
  /** Says that another word took the recording away. */
  protected readonly voiceNote = signal('');
  protected readonly compact = signal(false);
  protected readonly settingsOpen = signal(false);
  // Only the latest recording made in this draft can still be applied.
  private draftRecording?: string;
  // Recheck all clips when leaving, including ones whose board save failed or was coalesced.
  private readonly made = new Set<string>();

  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  constructor() {
    focusOwnCopy();
    const media = this.document.defaultView?.matchMedia?.(SMALL_SCREEN);
    if (media) {
      const resize = () => {
        // The keyboard of a tablet can make the page low: never fold a field that is being used.
        if (this.document.activeElement?.closest('.settings')) this.settingsOpen.set(true);
        this.compact.set(media.matches);
      };
      resize();
      media.addEventListener('change', resize);
      this.destroy.onDestroy(() => media.removeEventListener('change', resize));
    }
    // Back on a phone closes the child's view or the print preview, not the whole editor. A preview
    // opened from a list goes back to that list.
    backCloses(
      () => this.showing() || (this.preview() && !this.openedOnPreview()),
      () => {
        this.showing.set(false);
        this.preview.set(false);
      },
    );
    const route = this.route.snapshot;
    // «Друк» in the list of boards opens the editor straight on the print preview.
    void this.load(route.paramMap.get('id')!, route.queryParamMap.get('print') === '1');
    this.destroy.onDestroy(() => {
      this.settle(false);
      clearTimeout(this.titleTimer);
      // Wait for a save that is still running, so a recording it stores is not deleted under it.
      void (this.saving ?? Promise.resolve()).then(() =>
        this.recordings.deleteUnreferenced(this.made),
      );
    });
    effect((onCleanup) => {
      const records = this.records();
      const urls = new Map<string, string>();
      for (const record of records.values()) {
        urls.set(record.id, this.library.acquireObjectUrl(record));
      }
      this.images.set(urls);
      onCleanup(() => {
        for (const record of records.values()) {
          if (record.imageBlob) this.library.releaseObjectUrl(record.id);
        }
      });
    });
  }

  private async load(id: string, openPrint = false) {
    try {
      const board = await this.repo.get(id);
      if (this.destroy.destroyed) return;
      if (!board) {
        this.error.set('Дошку не знайдено.');
        return;
      }
      const records = await this.repo.pictures(board);
      if (this.destroy.destroyed) return;
      this.records.set(records);
      this.board.set(board);
      this.keepVoices(board);
      if (openPrint) {
        this.openedOnPreview.set(true);
        this.openPreview();
        // Drop `?print=1` from this history entry, so reload or Back returns to the editor.
        void this.router.navigate([], {
          relativeTo: this.route,
          queryParams: { print: null },
          queryParamsHandling: 'merge',
          replaceUrl: true,
        });
      }
    } catch (error) {
      if (this.destroy.destroyed) return;
      this.error.set(storageErrorMessage(error) ?? 'Не вдалося відкрити дошку.');
    }
  }

  /** The ready voices of the words the child will tap, for when there is no internet. */
  private keepVoices(board: TalkBoard) {
    if (!board.sound) return;
    const cells = board.cells.slice(0, grid(board.size).count);
    this.voices.keep(cells.flatMap((cell) => (cell && !cell.recordingId ? [cell.label] : [])));
  }

  protected toggleSettings(details: HTMLDetailsElement) {
    if (this.compact()) this.settingsOpen.set(details.open);
  }

  protected edit(index: number, dialog: HTMLDialogElement) {
    // The previous session's close event may still be queued.
    this.discardDraft();
    this.index.set(index);
    const cell = this.visible()[index];
    this.draft.set(cell && { ...cell });
    dialog.showModal();
  }

  /** The print preview starts at the top, not wherever the editor happened to be scrolled. */
  protected openPreview() {
    this.preview.set(true);
    this.document.defaultView?.scrollTo?.({ top: 0 });
  }

  protected closePreview() {
    this.preview.set(false);
    this.openedOnPreview.set(false);
  }

  protected pick() {
    void this.picker().open();
  }

  /**
   * A picture of another word brings its own caption, so the recording of the old word goes. It
   * stays with the teacher's own caption and with another picture of the same word.
   */
  protected picked(symbol: SymbolRecord) {
    const cell = this.draft();
    const label = cell?.label.trim();
    const custom = cell && label && label !== this.records().get(cell.symbolId)?.labelUk;
    this.records.update((records) => new Map(records).set(symbol.id, symbol));
    this.draft.set({ ...cell, symbolId: symbol.id, label: custom ? label : symbol.labelUk });
    const word = normalizeSpeechText;
    if (!cell?.recordingId || custom || word(symbol.labelUk) === word(cell.label)) return;
    const unsaved = !!this.draftRecording;
    this.recordingRemoved();
    this.voiceNote.set(
      unsaved
        ? 'Слово змінилося, тому новий запис голосу прибрано. Запишіть нове слово.'
        : 'Слово змінилося, тому запис голосу прибрано. Щоб повернути все, як було, натисніть «Скасувати».',
    );
  }

  protected recorded(id: string) {
    this.dropRecording();
    this.draftRecording = id;
    this.voiceNote.set('');
    this.made.add(id);
    this.draft.update((cell) => cell && { ...cell, recordingId: id });
  }

  protected recordingRemoved() {
    this.dropRecording();
    this.draft.update((cell) => {
      if (!cell) return cell;
      const rest = { ...cell };
      delete rest.recordingId;
      return rest;
    });
  }

  /**
   * A recording made in this dialog and replaced again goes away at once. A saved one stays until
   * the board that used it is saved without it: a failed save must never lose it.
   */
  private dropRecording() {
    if (this.draftRecording) void this.recordings.deleteUnreferenced([this.draftRecording]);
    this.draftRecording = undefined;
  }

  /** «Скасувати» or Escape: asks first when that would lose a recording made in this dialog. */
  protected async cancelCell(dialog: HTMLDialogElement, event?: Event) {
    if (!this.hasNewRecording()) {
      // Escape closes the dialog by itself.
      if (!event) dialog.close();
      return;
    }
    event?.preventDefault();
    if (await this.askToDropRecording()) dialog.close();
  }

  /** Chrome lets a page refuse `cancel` only once in a row, so the key itself is caught as well. */
  protected onEscape(event: Event) {
    const target = event.target as Element | null;
    const dialog = target?.closest?.<HTMLDialogElement>('dialog.cell-dialog');
    if (dialog?.open) void this.cancelCell(dialog, event);
  }

  private hasNewRecording(): boolean {
    return !!this.draftRecording || !!this.recorder()?.fragment() || !!this.pendingStores().length;
  }

  private askToDropRecording(): Promise<boolean> {
    return this.ask({
      title: 'Закрити без запису?',
      text: 'Новий запис голосу ще не збережено на дошці, і він зникне.',
      accept: 'Закрити без запису',
      cancel: 'Залишитись',
    });
  }

  protected dialogClosed(dialog: HTMLDialogElement) {
    // A queued close event may belong to a previous session.
    if (!dialog.open) this.discardDraft();
  }

  private discardDraft() {
    this.dropRecording();
    this.voiceNote.set('');
    this.draft.set(null);
    // Render the empty draft before another edit can reuse the recorder. Destroying it stops
    // the microphone and playback and prevents an unfinished store from reaching the next cell.
    if (this.recorder()) this.cdr.detectChanges();
  }

  protected apply(cell: TalkCell | null, dialog: HTMLDialogElement) {
    // Only the clip passed to the board is protected while its save is pending. Clearing the
    // cell leaves any newly recorded clip in the draft for disposal.
    if (cell?.recordingId === this.draftRecording) this.draftRecording = undefined;
    const cells = [...this.board()!.cells];
    cells[this.index()] = cell && { ...cell, label: cell.label.trim() };
    this.update({ cells });
    dialog.close();
  }

  protected move(from: number, to: number) {
    const cells = [...this.board()!.cells];
    [cells[from], cells[to]] = [cells[to], cells[from]];
    this.update({ cells });
    this.document
      .getElementById('talk-cell-' + to)
      ?.querySelector('button')
      ?.focus();
  }

  protected async resize(select: HTMLSelectElement) {
    const size = select.value as GridSize;
    const board = this.board()!;
    const count = newlyHidden(board, size);
    if (
      count &&
      !(await this.ask({
        title: 'Зменшити сітку?',
        text:
          'Заповнених клітинок, які буде приховано: ' +
          count +
          '. Вони знову з’являться, якщо збільшити сітку.',
        accept: 'Зменшити',
        cancel: 'Скасувати',
      }))
    ) {
      select.value = this.board()?.size ?? board.size;
      return;
    }
    const latest = this.board();
    if (!latest || this.destroy.destroyed) return;
    this.update({ size, cells: resizeCells(latest, size) });
  }

  /** The styled confirm dialog (same look as the delete dialogs); resolves to the user's answer. */
  private ask(question: Question): Promise<boolean> {
    const dialog = this.confirmDialog()?.nativeElement;
    if (!dialog || !dialog.isConnected || this.destroy.destroyed) return Promise.resolve(false);
    this.settle(false);
    if (dialog.open) dialog.close();
    return new Promise<boolean>((resolve) => {
      this.answer = resolve;
      this.question.set(question);
      // Render the text and buttons first, so the dialog opens with focus on a button.
      this.cdr.detectChanges();
      dialog.showModal();
    });
  }

  private settle(accepted: boolean) {
    const resolve = this.answer;
    this.answer = undefined;
    resolve?.(accepted);
  }

  protected answerQuestion(accepted: boolean, dialog: HTMLDialogElement) {
    this.settle(accepted);
    dialog.close();
  }

  /** Escape or any other close without a button counts as «Скасувати». */
  protected questionClosed(dialog: HTMLDialogElement) {
    // A queued close event of an earlier question must not cancel the one open now.
    if (!dialog.open) this.settle(false);
  }

  /** The title field while it is being edited, and the title to go back to if it is left empty. */
  protected readonly titleEdit = signal<{ text: string; before: string } | null>(null);
  private titleTimer?: ReturnType<typeof setTimeout>;

  protected typeTitle(text: string) {
    this.titleEdit.update((edit) => ({ text, before: edit?.before ?? this.board()!.title }));
    this.status.set('saving');
    clearTimeout(this.titleTimer);
    this.titleTimer = setTimeout(() => this.saveTitle(), TITLE_DEBOUNCE_MS);
  }

  private saveTitle() {
    clearTimeout(this.titleTimer);
    this.titleTimer = undefined;
    const edit = this.titleEdit();
    if (edit) this.update({ title: edit.text.trim() || edit.before });
  }

  protected rename(input: HTMLInputElement) {
    const waiting = this.titleTimer !== undefined;
    clearTimeout(this.titleTimer);
    this.titleTimer = undefined;
    input.value = input.value.trim() || (this.titleEdit()?.before ?? this.board()!.title);
    this.titleEdit.set(null);
    if (waiting || input.value !== this.board()!.title) this.update({ title: input.value });
  }

  protected update(change: Partial<TalkBoard>) {
    this.board.update((board) => ({ ...board!, ...change }));
    this.saving ??= this.flush();
  }

  // Coalesce edits made during a write, carrying forward only the new revision.
  private async flush() {
    this.status.set('saving');
    this.error.set('');
    try {
      while (true) {
        const snapshot = this.board()!;
        const saved = await this.repo.save(snapshot);
        if (this.board() === snapshot) {
          await this.forgetDeletedPictures();
          if (this.board() === snapshot) {
            this.board.set(saved);
            this.keepVoices(saved);
            this.status.set(this.titleTimer === undefined ? 'saved' : 'saving');
            return;
          }
        }
        this.board.update((board) => ({ ...board!, updatedAt: saved.updatedAt }));
      }
    } catch (error) {
      this.status.set('failed');
      this.error.set(saveErrorMessage(error, 'Не вдалося зберегти дошку.'));
    } finally {
      this.saving = undefined;
    }
  }

  /**
   * A picture deleted in another tab stays in `records` until reload. The saved cell keeps its
   * label (a label-only tile), so stop showing the cached picture for it.
   */
  private async forgetDeletedPictures() {
    const records = this.records();
    // Refreshing the picture cache is best effort. The board write has already committed.
    const missing = await this.repo.missingPictures(records.keys()).catch(() => new Set<string>());
    const current = this.records();
    // A new pick can replace a record while the read is pending. Keep that replacement.
    const stale = [...missing].filter((id) => current.get(id) === records.get(id));
    if (!stale.length) return;
    const refreshed = new Map(current);
    for (const id of stale) refreshed.delete(id);
    this.records.set(refreshed);
  }

  private pendingStores(): Promise<void>[] {
    const store = this.recorder()?.pendingStore();
    return store ? [store] : [];
  }

  async canLeave() {
    // A clip stopped just now is still being stored: let it hand its id over, so the clean-up
    // when this editor closes knows about it. A new clip can finish while a save runs, so recheck.
    const waited = new Set<Promise<void>>();
    const fresh = () => this.pendingStores().filter((store) => !waited.has(store));
    for (;;) {
      // The browser's Back button leaves without a `change` event.
      if (this.titleTimer !== undefined) this.saveTitle();
      const stores = fresh();
      if (stores.length) {
        for (const store of stores) waited.add(store);
        await Promise.allSettled(stores);
        continue;
      }
      await this.saving;
      if (!fresh().length && !this.saving && this.titleTimer === undefined) break;
    }
    if (this.recorder()?.fragment()) {
      const leave = await this.ask({
        title: 'Вийти без уривка?',
        text: 'Уривок перерваного запису ще не збережено, і він зникне.',
        accept: 'Вийти',
        cancel: 'Залишитись',
      });
      if (!leave) return false;
    } else if (this.draftRecording && !(await this.askToDropRecording())) {
      return false;
    }
    return (
      this.status() === 'saved' ||
      this.ask({
        title: 'Вийти без збереження?',
        text: 'Зміни не збережено.',
        accept: 'Вийти',
        cancel: 'Залишитись',
      })
    );
  }

  protected onVisibilityChange() {
    if (this.document.visibilityState === 'hidden') this.saveTyped();
  }

  /** A phone may drop a hidden page without a word: do not leave the last typing to the timer. */
  protected saveTyped() {
    if (this.titleTimer !== undefined) this.saveTitle();
  }

  /** The open cell dialog holds something «Зберегти» has not put on the board yet. */
  private cellChanged(): boolean {
    const draft = this.draft();
    const content = (cell: TalkCell | null | undefined) =>
      JSON.stringify(cell && [cell.symbolId, cell.label.trim(), cell.group, cell.recordingId]);
    return !!draft && content(draft) !== content(this.board()?.cells[this.index()]);
  }

  protected guardUnload(event: BeforeUnloadEvent) {
    if (
      this.pendingStores().length ||
      this.recorder()?.fragment() ||
      this.cellChanged() ||
      this.status() !== 'saved'
    ) {
      event.preventDefault();
    }
  }

  protected async print() {
    const images = this.document.querySelectorAll('app-talk-print img');
    await Promise.allSettled([
      this.document.fonts.ready,
      ...Array.from(images, (image) => (image as HTMLImageElement).decode()),
    ]);
    if (!this.destroy.destroyed && this.preview()) this.document.defaultView?.print();
  }
}
