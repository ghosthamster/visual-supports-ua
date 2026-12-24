import { NgTemplateOutlet } from '@angular/common';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  Injector,
  inject,
  linkedSignal,
  signal,
  viewChild,
  viewChildren,
  ViewEncapsulation,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import type { Board, BoardItem, SymbolRecord } from '../../core/models';
import {
  copyDay,
  DAY_NAMES,
  MAX_DAY_CARDS,
  MAX_DAY_NOTE,
  replaceDay,
  resizeWeek,
  weekColumns,
} from '../../core/week';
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
import { ShareDialog } from '../share/share-dialog';
import { MissingPicturesNote } from '../boards/missing-pictures';
import { SymbolPicker } from '../symbols/symbol-picker';
import { BoardLoadState } from './board-load-state';
import { BoardSession } from './board-session';

type Target = number | 'reward';
const limits = {
  firstThen: [2, 3],
  schedule: [3, 10],
  week: [0, MAX_DAY_CARDS],
  choice: [2, 4],
  token: [0, 0], // Tokens are resized in sets of 3, 5 or 10 by BoardStyleControls.
};

@Component({
  selector: 'app-board-editor-page',
  imports: [
    BoardLoadState,
    BoardStyleControls,
    BoardView,
    MissingPicturesNote,
    SymbolPicker,
    RouterLink,
    NgTemplateOutlet,
    ShareDialog,
  ],
  providers: [BoardSession],
  templateUrl: './board-editor-page.html',
  styleUrl: './board-editor-page.scss',
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:keydown)': 'onKey($event)',
    '(document:keydown.escape)': 'onMoreEscape($event)',
    '(document:click)': 'onDocumentClick($event)',
    '(window:pagehide)': 'session.flush()',
    '(document:visibilitychange)': 'onVisibilityChange()',
    '(window:beforeunload)': 'session.guardUnload($event)',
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
  private readonly injector = inject(Injector);
  private readonly cards = viewChildren<ElementRef<HTMLButtonElement>>('card');
  private readonly addCard = viewChild<ElementRef<HTMLButtonElement>>('addCard');
  private readonly moreToggle = viewChild<ElementRef<HTMLButtonElement>>('moreToggle');
  private lastTyping?: { field: string; at: number };
  /** The title field is empty: that is not saved, and the last title comes back on leaving it. */
  protected readonly titleEmpty = signal(false);
  protected readonly moveStatus = signal('');
  protected readonly cardStatus = signal('');
  protected readonly history = linkedSignal<Board[]>(() => {
    this.session.revision();
    return [];
  });
  protected readonly compact = signal(false);
  /** On a phone the duplicate and share actions sit behind one «Ще дії» button. */
  protected readonly moreActions = signal(false);
  protected readonly tokenOptions = signal<TokenSymbolOption[]>([]);
  protected readonly copying = signal(false);
  protected readonly copyError = signal(false);
  protected readonly target = signal<Target>(0);
  protected readonly names = DAY_NAMES;
  protected readonly weekLengths = [5, 7] as const;
  protected readonly noteLimit = MAX_DAY_NOTE;
  protected readonly destinations = signal<number[]>([]);
  protected readonly day = this.session.day;
  protected readonly entries = computed(() => {
    const board = this.session.board();
    if (!board) return [];
    return board.type === 'week' ? weekColumns(board)[this.day()].items : board.items;
  });
  /** Show the first-step hint only while every card is empty. */
  protected readonly hasNoSymbols = computed(() => !this.entries().some((entry) => entry.symbolId));
  protected readonly item = computed(() => {
    const board = this.session.board();
    const index = this.target();
    return index === 'reward' ? board?.reward : this.entries()[index];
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

  protected onVisibilityChange(): void {
    if (document.visibilityState === 'hidden') void this.session.flush();
    else if (document.visibilityState === 'visible') void this.session.checkForChanges();
  }

  protected settingsChange(next: Board): void {
    const board = this.session.board()!;
    const heading = next.items.findIndex((entry, i) => entry.heading !== board.items[i]?.heading);
    const field =
      next.header !== board.header
        ? 'header'
        : next.items.length === board.items.length && heading >= 0
          ? `heading:${heading}`
          : undefined;
    this.change(next, field);
  }

  private change(next: Board, field?: string, picked?: SymbolRecord): void {
    const board = this.session.board()!;
    const now = Date.now();
    if (
      !field ||
      !this.history().length ||
      this.lastTyping?.field !== field ||
      now - this.lastTyping.at >= 1000
    ) {
      this.history.update((entries) => [...entries.slice(-19), board]);
    }
    this.lastTyping = field ? { field, at: now } : undefined;
    this.session.change(next, 500, picked);
  }

  protected setWeekLength(length: 5 | 7): void {
    const board = this.session.board()!;
    if (board.days?.length === length) return;
    if (
      length === 5 &&
      board.days?.slice(5).some((d) => d.count || d.note) &&
      !window.confirm('Видалити картки й нотатки за суботу та неділю?')
    )
      return;
    this.change(resizeWeek(board, length));
  }

  protected setNote(note: string): void {
    const board = this.session.board()!;
    const days = board.days!.map((day, i) => (i === this.day() ? { ...day, note } : day));
    this.change({ ...board, days }, 'note:' + this.day());
  }

  protected toggleDestination(index: number): void {
    this.destinations.update((days) =>
      days.includes(index) ? days.filter((d) => d !== index) : [...days, index],
    );
  }

  protected copyCards(): void {
    this.change(copyDay(this.session.board()!, this.day(), this.destinations()));
    this.cardStatus.set('Картки скопійовано');
  }

  private changeItems(items: BoardItem[], field?: string, picked?: SymbolRecord): void {
    const board = this.session.board()!;
    this.change(
      board.type === 'week' ? replaceDay(board, this.day(), items) : { ...board, items },
      field,
      picked,
    );
  }

  protected rename(value: string): void {
    this.titleEmpty.set(!value.trim());
    if (value.trim()) this.change({ ...this.session.board()!, title: value }, 'title');
  }

  protected undo(): void {
    const previous = this.history().at(-1);
    if (!previous) return;
    this.lastTyping = undefined;
    this.history.update((entries) => entries.slice(0, -1));
    this.session.change(previous, 500);
  }

  protected onMoreEscape(event: Event): void {
    if (
      event.defaultPrevented ||
      (event.target instanceof Element && event.target.closest('dialog[open]'))
    ) {
      return;
    }
    this.closeMore(true);
  }

  private closeMore(restoreFocus: boolean): void {
    if (!this.moreActions()) return;
    this.moreActions.set(false);
    if (restoreFocus) this.moreToggle()?.nativeElement.focus();
  }

  /** A click anywhere outside the toggle and the open menu closes it. */
  protected onDocumentClick(event: MouseEvent): void {
    if (!this.moreActions()) return;
    const target = event.target;
    if (target instanceof Element && target.closest('.more-toggle, #board-more-actions') !== null)
      return;
    const document = this.moreToggle()?.nativeElement.ownerDocument;
    const active = document?.activeElement;
    this.closeMore(
      !!active && (active === document?.body || !!active.closest('#board-more-actions')),
    );
  }

  protected onKey(event: KeyboardEvent): void {
    if (
      !(event.ctrlKey || event.metaKey) ||
      event.key.toLowerCase() !== 'z' ||
      event.shiftKey ||
      event.defaultPrevented ||
      (event.target instanceof Element &&
        event.target.closest(
          'input, textarea, select, [contenteditable]:not([contenteditable="false"]), app-symbol-picker',
        ))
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
    const field =
      'label' in patch && !('symbolId' in patch) ? `label:${this.day()}:${index}` : undefined;
    if (index === 'reward') this.change({ ...board, reward: updated }, field, picked);
    else
      this.changeItems(
        this.entries().map((item, i) => (i === index ? updated : item)),
        field,
        picked,
      );
  }

  protected label(item: BoardItem): string {
    return this.session.missing(item)
      ? 'символ видалено'
      : resolveItemLabel(item, this.session.labels()) || item.heading || 'Додати символ';
  }

  protected openTools(index: Target, dialog: HTMLDialogElement): void {
    this.target.set(index);
    this.moveStatus.set('');
    this.cardStatus.set('');
    dialog.showModal();
  }

  protected move(direction: number, opposite: HTMLButtonElement): void {
    const index = this.target();
    if (index === 'reward' || !this.entries()[index + direction]) return;
    const items = [...this.entries()];
    const next = index + direction;
    [items[index], items[next]] = [items[next], items[index]];
    this.changeItems(items);
    this.target.set(next);
    this.moveStatus.set(`Картку переміщено на позицію ${next + 1} з ${items.length}`);
    if (!items[next + direction]) {
      afterNextRender(() => opposite.focus(), { injector: this.injector });
    }
  }

  protected remove(): void {
    const index = this.target();
    const board = this.session.board()!;
    if (index === 'reward' || this.entries().length <= limits[board.type][0]) return;
    this.changeItems(this.entries().filter((_, i) => i !== index));
    this.cardStatus.set('Картку видалено');
    afterNextRender(
      () => {
        (this.cards()[index - 1] ?? this.addCard())?.nativeElement.focus();
      },
      { injector: this.injector },
    );
  }

  protected add(): void {
    const board = this.session.board()!;
    const index = this.entries().length;
    if (index >= limits[board.type][1]) return;
    const item =
      board.type === 'firstThen'
        ? createEmptyBoardItem(DEFAULT_FIRST_THEN_HEADINGS[index], DEFAULT_FIRST_THEN_COLORS[index])
        : createEmptyBoardItem();
    this.changeItems([...this.entries(), item]);
    if (board.type === 'week') {
      afterNextRender(() => this.cards()[index]?.nativeElement.focus(), {
        injector: this.injector,
      });
    }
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
