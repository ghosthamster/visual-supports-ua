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
import { SymbolCard } from '../boards/symbol-card/symbol-card';
import { FITZGERALD_KEY, getFitzgeraldSpecForGroup } from '../card-sets/card-sets.data';
import { SymbolImage } from '../symbols/symbol-image';
import { SymbolPicker } from '../symbols/symbol-picker';
import { TalkPrint } from './talk-print';
import { TalkShow } from './talk-show';

@Component({
  selector: 'app-talk-editor',
  imports: [FormsModule, RouterLink, SymbolCard, SymbolPicker, SymbolImage, TalkPrint, TalkShow],
  templateUrl: './talk-editor.html',
  styleUrl: './talk.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(window:beforeunload)': 'guardUnload($event)' },
})
export class TalkEditor {
  private readonly repo = inject(TalkBoardRepository);
  private readonly library = inject(SymbolLibraryService);
  private readonly document = inject(DOCUMENT);
  private readonly destroy = inject(DestroyRef);
  private readonly picker = viewChild.required(SymbolPicker);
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

  constructor() {
    void this.load(inject(ActivatedRoute).snapshot.paramMap.get('id')!);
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
    this.index.set(index);
    const cell = this.visible()[index];
    this.draft.set(cell && { ...cell });
    dialog.showModal();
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

  protected apply(cell: TalkCell | null, dialog: HTMLDialogElement) {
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
