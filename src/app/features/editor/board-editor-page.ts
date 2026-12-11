import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  linkedSignal,
  signal,
  viewChild,
  ViewEncapsulation,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import type { Board, BoardItem, SymbolRecord } from '../../core/models';
import { BoardRepository } from '../../core/services/board-repository';
import { SymbolLibraryService } from '../../core/services/symbol-library.service';
import {
  BoardStyleControls,
  BoardView,
  computeBoardPrintLayout,
  createEmptyBoardItem,
  DEFAULT_FIRST_THEN_COLORS,
  DEFAULT_FIRST_THEN_HEADINGS,
  resolveItemLabel,
  type TokenSymbolOption,
} from '../boards';
import { SymbolPicker } from '../symbols/symbol-picker';
import { BoardLoadState } from './board-load-state';
import { BoardSession } from './board-session';

type Target = number | 'reward';
const limits = {
  firstThen: [2, 3],
  schedule: [3, 10],
  choice: [2, 4],
  token: [0, 0], // Tokens are resized in sets of 3, 5 or 10 by BoardStyleControls.
};

@Component({
  selector: 'app-board-editor-page',
  imports: [
    BoardLoadState,
    BoardStyleControls,
    BoardView,
    SymbolPicker,
    RouterLink,
    NgTemplateOutlet,
  ],
  providers: [BoardSession],
  templateUrl: './board-editor-page.html',
  styleUrl: './board-editor-page.scss',
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:keydown)': 'onKey($event)',
    '(window:pagehide)': 'session.flush()',
  },
})
export class BoardEditorPage {
  readonly session = inject(BoardSession);
  private readonly destroyRef = inject(DestroyRef);
  private readonly router = inject(Router);
  private readonly repository = inject(BoardRepository);
  private readonly library = inject(SymbolLibraryService);
  private readonly picker = viewChild.required(SymbolPicker);
  private readonly boardType = computed(() => this.session.board()?.type);
  private readonly boardId = computed(() => this.session.board()?.id);
  protected readonly history = linkedSignal<Board[]>(() => {
    this.boardId();
    return [];
  });
  protected readonly compact = signal(false);
  protected readonly tokenOptions = signal<TokenSymbolOption[]>([]);
  protected readonly copying = signal(false);
  protected readonly copyError = signal(false);
  protected readonly target = signal<Target>(0);
  protected readonly item = computed(() => {
    const board = this.session.board();
    const index = this.target();
    return index === 'reward' ? board?.reward : board?.items[index];
  });
  protected readonly hint = computed(() => {
    const board = this.session.board();
    return board && computeBoardPrintLayout(board).hintUk;
  });
  protected readonly limits = limits;

  constructor() {
    const media = window.matchMedia?.('(max-width: 64rem)');
    if (media) {
      const resize = () => this.compact.set(media.matches);
      resize();
      media.addEventListener('change', resize);
      this.destroyRef.onDestroy(() => media.removeEventListener('change', resize));
    }
    effect(() => {
      if (this.boardType() === 'token') {
        void this.loadTokenOptions();
      }
    });
  }

  private async loadTokenOptions(): Promise<void> {
    const records = await this.library.all().catch(() => []);
    this.tokenOptions.set(records.map((record) => ({ id: record.id, label: record.labelUk })));
  }

  protected change(next: Board, picked?: SymbolRecord): void {
    const board = this.session.board()!;
    this.history.update((entries) => [...entries.slice(-19), board]);
    this.session.change(next, 500, picked);
  }

  protected rename(value: string): void {
    if (value.trim()) this.change({ ...this.session.board()!, title: value });
  }

  protected undo(): void {
    const previous = this.history().at(-1);
    if (!previous) return;
    this.history.update((entries) => entries.slice(0, -1));
    this.session.change(previous, 500);
  }

  protected onKey(event: KeyboardEvent): void {
    if (
      !(event.ctrlKey || event.metaKey) ||
      event.key.toLowerCase() !== 'z' ||
      event.shiftKey ||
      event.defaultPrevented ||
      (event.target instanceof Element && event.target.closest('app-symbol-picker'))
    )
      return;
    if (this.history().length) {
      event.preventDefault();
      this.undo();
    }
  }

  protected pick(target: Target): void {
    this.target.set(target);
    void this.picker().open();
  }

  protected assign(record?: SymbolRecord): void {
    this.patch({ symbolId: record?.id ?? null, done: false, label: undefined }, record);
    if (record && this.session.board()?.type === 'token') void this.loadTokenOptions();
  }

  protected patch(patch: Partial<BoardItem>, picked?: SymbolRecord): void {
    const board = this.session.board()!;
    const index = this.target();
    const updated = { ...createEmptyBoardItem(), ...this.item(), ...patch };
    if (index === 'reward') this.change({ ...board, reward: updated }, picked);
    else
      this.change(
        { ...board, items: board.items.map((item, i) => (i === index ? updated : item)) },
        picked,
      );
  }

  protected label(item: BoardItem): string {
    return this.session.missing(item)
      ? 'символ видалено'
      : resolveItemLabel(item, this.session.labels()) || item.heading || 'Порожня картка';
  }

  protected move(direction: number): void {
    const index = this.target();
    const board = this.session.board()!;
    if (index === 'reward' || !board.items[index + direction]) return;
    const items = [...board.items];
    const next = index + direction;
    [items[index], items[next]] = [items[next], items[index]];
    this.change({ ...board, items });
    this.target.set(next);
  }

  protected remove(): void {
    const index = this.target();
    const board = this.session.board()!;
    if (index === 'reward' || board.items.length <= limits[board.type][0]) return;
    this.change({ ...board, items: board.items.filter((_, i) => i !== index) });
  }

  protected add(): void {
    const board = this.session.board()!;
    const index = board.items.length;
    if (index >= limits[board.type][1]) return;
    const item =
      board.type === 'firstThen'
        ? createEmptyBoardItem(DEFAULT_FIRST_THEN_HEADINGS[index], DEFAULT_FIRST_THEN_COLORS[index])
        : createEmptyBoardItem();
    this.change({ ...board, items: [...board.items, item] });
  }

  protected toggle(index: number): void {
    const board = this.session.board()!;
    if (board.type === 'token') {
      const items = board.items.map((item, i) =>
        i === index ? { ...item, done: !item.done } : item,
      );
      this.change({ ...board, items });
    }
  }

  protected async duplicate(): Promise<void> {
    this.copying.set(true);
    this.copyError.set(false);
    try {
      const board = this.session.board()!;
      if (!(await this.session.flush())) return;
      const copy = await this.repository.duplicate(board.id);
      if (!this.destroyRef.destroyed && this.session.board()?.id === board.id)
        await this.router.navigate(['/board', copy.id, 'edit']);
    } catch {
      this.copyError.set(true);
    } finally {
      this.copying.set(false);
    }
  }
}
