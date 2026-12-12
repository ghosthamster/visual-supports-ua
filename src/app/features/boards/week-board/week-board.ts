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
  viewChildren,
} from '@angular/core';
import type { Board } from '../../../core/models';
import { DAY_NAMES, dayLabel, SHORT_DAYS, todayIndex, weekColumns } from '../../../core/week';
import {
  BoardMode,
  resolveBoardFontStack,
  resolveItemImage,
  resolveItemLabel,
  SymbolImageMap,
  SymbolLabelMap,
} from '../board-ui.types';
import { ScheduleBoard } from '../schedule-board/schedule-board';
import { WeekPrint } from './week-print';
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
    '(document:visibilitychange)': 'today.set(localDay())',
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

  protected readonly names = DAY_NAMES;
  protected readonly short = SHORT_DAYS;
  protected readonly dayLabel = dayLabel;
  protected readonly localDay = todayIndex;
  protected readonly today = signal(todayIndex());
  protected readonly label = resolveItemLabel;
  protected readonly image = resolveItemImage;
  protected readonly font = computed(() => resolveBoardFontStack(this.board().style.fontFamily));
  protected readonly columns = computed(() => weekColumns(this.board()));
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
  private touch?: Touch;

  constructor() {
    let timer: ReturnType<typeof setTimeout>;
    const refresh = () => {
      this.today.set(todayIndex());
      const midnight = new Date();
      midnight.setHours(24, 0, 0, 0);
      timer = setTimeout(refresh, midnight.getTime() - Date.now());
    };
    refresh();
    inject(DestroyRef).onDestroy(() => clearTimeout(timer));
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
    this.go(event.key === 'ArrowLeft' ? -1 : 1);
    if (editing) this.tabs()[this.day()].nativeElement.focus();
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
