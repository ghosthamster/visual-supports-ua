import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  DOCUMENT,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import type { SymbolRecord } from '../../core/models';
import { RecordingRepository } from '../../core/services/recording-repository';
import { SymbolLibraryService } from '../../core/services/symbol-library.service';
import { TalkBoardRepository } from '../../core/services/talk-board-repository';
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
import { SymbolCard } from '../boards/symbol-card/symbol-card';
import { FITZGERALD_KEY, getFitzgeraldSpecForGroup } from '../card-sets/card-sets.data';
import { SymbolImage } from '../symbols/symbol-image';
import { SymbolPicker } from '../symbols/symbol-picker';
import { TalkPrint } from './talk-print';
import { TalkShow } from './talk-show';

@Component({
  selector: 'app-talk-editor',
  imports: [
    FormsModule,
    RouterLink,
    SymbolCard,
    SymbolPicker,
    SymbolImage,
    TalkPrint,
    TalkShow,
    VoiceRecorder,
  ],
  templateUrl: './talk-editor.html',
  styleUrl: './talk.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(window:beforeunload)': 'guardUnload($event)' },
})
export class TalkEditor {
  private readonly repo = inject(TalkBoardRepository);
  private readonly library = inject(SymbolLibraryService);
  private readonly recordings = inject(RecordingRepository);
  private readonly document = inject(DOCUMENT);
  private readonly destroy = inject(DestroyRef);
  private readonly picker = viewChild.required(SymbolPicker);
  protected readonly recorder = viewChild(VoiceRecorder);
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
  protected readonly landscape = signal(false);
  protected readonly cuts = signal(false);
  protected readonly index = signal(0);
  protected readonly draft = signal<TalkCell | null>(null);
  // Recordings made in the open dialog (dropped if it is cancelled), and every one made while
  // this editor is open (dropped when it closes, unless a saved board uses them). A recording a
  // cell stops using is deleted by the board save itself, in the same transaction.
  private madeInDialog = new Set<string>();
  private readonly made = new Set<string>();
  private applied = false;

  constructor() {
    void this.load(inject(ActivatedRoute).snapshot.paramMap.get('id')!);
    this.destroy.onDestroy(() => {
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

  private async load(id: string) {
    try {
      const board = await this.repo.get(id);
      if (!board) {
        this.error.set('Дошку не знайдено.');
        return;
      }
      this.records.set(await this.repo.pictures(board));
      this.board.set(board);
    } catch {
      this.error.set('Не вдалося відкрити дошку.');
    }
  }

  protected edit(index: number, dialog: HTMLDialogElement) {
    // The previous session's `close` event may still be queued (it is ignored once the dialog is
    // open again, see dialogClosed), so settle that session's recordings here.
    this.settleDialogRecordings();
    this.applied = false;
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

  protected pick() {
    void this.picker().open();
  }

  protected picked(symbol: SymbolRecord) {
    const cell = this.draft();
    const label = cell?.label.trim();
    const custom = cell && label && label !== this.records().get(cell.symbolId)?.labelUk;
    this.records.update((records) => new Map(records).set(symbol.id, symbol));
    this.draft.set({ ...cell, symbolId: symbol.id, label: custom ? label : symbol.labelUk });
  }

  protected recorded(id: string) {
    this.dropRecording(this.draft()?.recordingId);
    this.madeInDialog.add(id);
    this.made.add(id);
    this.draft.update((cell) => cell && { ...cell, recordingId: id });
  }

  protected recordingRemoved() {
    this.dropRecording(this.draft()?.recordingId);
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
  private dropRecording(id: string | undefined) {
    if (id && this.madeInDialog.delete(id)) void this.recordings.deleteUnreferenced([id]);
  }

  /**
   * Runs whenever the cell dialog closes (Save, Cancel, Escape): dropping the draft destroys the
   * recorder, which stops a running recording, releases the microphone and stops playback.
   *
   * Browsers fire `close` as a queued task. If the dialog was reopened meanwhile the event belongs
   * to the previous session and must not clear the new cell's draft.
   */
  protected dialogClosed(dialog: HTMLDialogElement) {
    if (dialog.open) return;
    this.settleDialogRecordings();
    this.draft.set(null);
  }

  private settleDialogRecordings() {
    if (!this.applied) void this.recordings.deleteUnreferenced(this.madeInDialog);
    this.madeInDialog.clear();
  }

  protected apply(cell: TalkCell | null, dialog: HTMLDialogElement) {
    this.applied = true;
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

  protected resize(select: HTMLSelectElement) {
    const size = select.value as GridSize;
    const board = this.board()!;
    const count = newlyHidden(board, size);
    if (
      count &&
      !confirm(
        'Заповнених клітинок, які буде приховано: ' +
          count +
          '. Вони знову з’являться, якщо збільшити сітку. Зменшити сітку?',
      )
    ) {
      select.value = board.size;
      return;
    }
    this.update({ size, cells: resizeCells(board, size) });
  }

  protected rename(input: HTMLInputElement) {
    input.value = input.value.trim() || this.board()!.title;
    if (input.value !== this.board()!.title) this.update({ title: input.value });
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
          this.board.set(saved);
          this.status.set('saved');
          return;
        }
        this.board.update((board) => ({ ...board!, updatedAt: saved.updatedAt }));
      }
    } catch (error) {
      this.status.set('failed');
      this.error.set(
        error instanceof Error && error.name === 'Error'
          ? error.message
          : 'Не вдалося зберегти дошку.',
      );
    } finally {
      this.saving = undefined;
    }
  }

  async canLeave() {
    await this.saving;
    return this.status() === 'saved' || confirm('Зміни не збережено. Вийти без збереження?');
  }

  protected guardUnload(event: BeforeUnloadEvent) {
    if (this.status() !== 'saved') event.preventDefault();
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
