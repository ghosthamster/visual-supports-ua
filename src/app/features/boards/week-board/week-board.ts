import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  input,
  model,
  output,
  signal,
  viewChild,
  viewChildren,
} from '@angular/core';
import type { Board } from '../../../core/models';
import {
  DAY_NAMES,
  dayLabel,
  openingDayFor,
  SHORT_DAYS,
  todayIndex,
  weekColumns,
} from '../../../core/week';
import {
  BoardMode,
  formatLabelCase,
  normalizeFontName,
  resolveBoardFontStack,
  resolveItemImage,
  resolveItemLabel,
  SymbolImageMap,
  SymbolLabelMap,
} from '../board-ui.types';
import { cancelledText, isCancelled } from '../../../core/plan-change';
import { ScheduleBoard } from '../schedule-board/schedule-board';
import { WeekPrint } from './week-print';
import { widestWordEms } from '../label-fit';
import { SymbolCard } from '../symbol-card/symbol-card';

@Component({
  selector: 'app-week-board',
  imports: [ScheduleBoard, SymbolCard, WeekPrint],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './week-board.html',
  styleUrl: './week-board.scss',
  host: {
    '[attr.data-theme]': 'board().style.highContrast ? "contrast" : null',
    '[class.show]': 'mode() === "show"',
    '(document:keydown)': 'onKey($event)',
    '(touchstart)': 'startSwipe($event)',
    '(touchend)': 'endSwipe($event)',
    '(document:visibilitychange)': 'onVisibility()',
  },
})
export class WeekBoard {
  readonly board = input.required<Board>();
  readonly symbolImages = input<SymbolImageMap>({});
  readonly symbolLabels = input<SymbolLabelMap>({});
  readonly mode = input<BoardMode>('edit');
  readonly day = model(0);
  readonly itemPick = output<number>();
  readonly toggleDone = output<number>();
  readonly resetAll = output<void>();
  /** Play the teacher's recording of this card, by its place in the whole week. */
  readonly hear = output<number | null>();

  protected readonly names = DAY_NAMES;
  protected readonly short = SHORT_DAYS;
  protected readonly dayLabel = dayLabel;
  protected readonly today = signal(todayIndex());
  protected readonly label = resolveItemLabel;
  protected readonly image = resolveItemImage;
  protected readonly isCancelled = isCancelled;
  protected readonly cancelledText = cancelledText;
  protected readonly font = computed(() => resolveBoardFontStack(this.board().style.fontFamily));
  protected readonly columns = computed(() => weekColumns(this.board()));
  /**
   * Words only: up to which width of the editor, in rem, its columns are too narrow for the longest
   * word. Up to there it shows one day at a time, as every week does up to 40rem.
   */
  protected readonly oneDay = computed(() => {
    const { wordsOnly, fontFamily, letterCase } = this.board().style;
    if (!wordsOnly) return null;
    const font = normalizeFontName(fontFamily);
    const words = this.board()
      .items.filter((item) => item.symbolId)
      .map((item) => formatLabelCase(this.label(item, this.symbolLabels()), letterCase));
    const ems = Math.max(0, ...words.map((word) => widestWordEms(word, font)));
    // 0.56rem letters in 96 % of the card's width; its frames, paddings and the gap take 2.3rem.
    const rem = this.columns().length * (ems * 0.58 + 2.3) + 0.75;
    return rem <= 40 ? null : rem <= 44 ? '44' : rem <= 50 ? '50' : 'always';
  });
  protected readonly selected = computed(() => this.columns()[this.day()]);
  protected readonly schedule = computed<Board>(() => {
    const { index, items } = this.selected();
    const board = this.board();
    return {
      ...board,
      days: undefined,
      type: 'schedule',
      id: board.id + ':' + index,
      items,
      header: undefined,
      style: { ...board.style, orientation: 'vertical', showMode: 'all', showDoneColumn: false },
    };
  });
  protected readonly filled = computed(() => this.selected().items.some((item) => item.symbolId));
  private readonly tabs = viewChildren<ElementRef<HTMLButtonElement>>('tab');
  private readonly prev = viewChild<ElementRef<HTMLButtonElement>>('prev');
  private readonly next = viewChild<ElementRef<HTMLButtonElement>>('next');
  private touch?: Touch;

  constructor() {
    this.refresh();
    inject(DestroyRef).onDestroy(() => clearTimeout(this.timer));
  }

  private timer?: ReturnType<typeof setTimeout>;

  /**
   * Re-reads the local day and re-arms the timer for the next local midnight. Timers drift or
   * pause while a device sleeps, so this also runs when the page becomes visible again.
   */
  private refresh(): void {
    clearTimeout(this.timer);
    const previous = this.today();
    const current = todayIndex();
    if (current !== previous) {
      this.today.set(current);
      // The kid screen follows the calendar, unless someone is looking at another day.
      const length = this.columns().length;
      if (this.mode() === 'show' && this.day() === openingDayFor(previous, length)) {
        this.day.set(openingDayFor(current, length));
      }
    }
    const midnight = new Date();
    midnight.setHours(24, 0, 0, 0);
    this.timer = setTimeout(() => this.refresh(), Math.max(midnight.getTime() - Date.now(), 1000));
  }

  protected onVisibility(): void {
    if (document.visibilityState === 'visible') this.refresh();
  }

  protected go(delta: number): void {
    const length = this.columns().length;
    this.day.set((this.day() + delta + length) % length);
  }

  protected onKey(event: KeyboardEvent): void {
    if (event.altKey || event.metaKey || event.ctrlKey || event.defaultPrevented) return;
    if (this.mode() === 'print') return;
    const editing = this.mode() === 'edit';
    if (editing && !this.tabs().some((tab) => tab.nativeElement === event.target)) return;
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    if (event.repeat) return;
    this.go(event.key === 'ArrowLeft' ? -1 : 1);
    // The focused card is replaced by the next day's cards, so keep focus on something that stays.
    const target = editing
      ? this.tabs()[this.day()]
      : event.key === 'ArrowLeft'
        ? this.prev()
        : this.next();
    target?.nativeElement.focus();
  }

  protected startSwipe(event: TouchEvent): void {
    this.touch = event.touches.length === 1 ? event.touches[0] : undefined;
  }

  protected endSwipe(event: TouchEvent): void {
    const start = this.touch;
    this.touch = undefined;
    if (!start || this.mode() !== 'show') return;
    const end = event.changedTouches[0];
    const dx = end.clientX - start.clientX;
    if (Math.abs(dx) >= 55 && Math.abs(dx) > 1.5 * Math.abs(end.clientY - start.clientY)) {
      this.go(dx < 0 ? 1 : -1);
    }
  }
}
