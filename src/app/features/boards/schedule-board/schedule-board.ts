import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { Board, BoardItem } from '../../../core/models';
import {
  BoardMode,
  resolveBoardFontStack,
  resolveItemImage,
  resolveItemLabel,
  SymbolImageMap,
  SymbolLabelMap,
} from '../board-ui.types';
import { computeBoardPrintLayout, ScheduleSliceSpec } from '../print-layout';
import { SymbolCard } from '../symbol-card/symbol-card';

interface ScheduleStep {
  index: number;
  item: BoardItem;
  imageUrl: string | null;
  label: string;
  isEmpty: boolean;
}

@Component({
  selector: 'app-schedule-board',
  imports: [SymbolCard],
  templateUrl: './schedule-board.html',
  styleUrl: './schedule-board.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ScheduleBoard {
  readonly board = input.required<Board>();
  readonly symbolImages = input<SymbolImageMap>({});
  readonly symbolLabels = input<SymbolLabelMap>({});
  readonly mode = input<BoardMode>('edit');
  /** Optional A4 page slice supplied by BoardPrintPages when paginating long schedules. */
  readonly printSlice = input<ScheduleSliceSpec | null>(null);
  /** Optional column count override for horizontal print grids. */
  readonly printColumns = input<number | null>(null);

  readonly itemPick = output<number>();
  readonly toggleDone = output<number>();

  protected readonly style = computed(() => this.board().style);
  protected readonly fontStack = computed(() => resolveBoardFontStack(this.style().fontFamily));
  protected readonly orientation = computed(() => this.style().orientation ?? 'vertical');
  protected readonly showDoneColumn = computed(() => Boolean(this.style().showDoneColumn));
  protected readonly printLayout = computed(() => computeBoardPrintLayout(this.board()));
  protected readonly cardSize = computed(() =>
    this.mode() === 'print' ? this.printLayout().effectiveSize : this.style().symbolSize,
  );

  protected readonly allSteps = computed<ScheduleStep[]>(() => {
    const images = this.symbolImages();
    const labels = this.symbolLabels();
    return this.board().items.map((item, index) => ({
      index,
      item,
      imageUrl: resolveItemImage(item, images),
      label: resolveItemLabel(item, labels),
      isEmpty: !item.symbolId,
    }));
  });

  protected readonly steps = computed<ScheduleStep[]>(() => {
    const all = this.allSteps();
    const slice = this.printSlice();
    if (this.mode() !== 'print' || !slice) {
      return all;
    }
    return all.slice(slice.start, slice.end);
  });

  protected readonly horizontalPrintRows = computed<ScheduleStep[][]>(() => {
    const items = this.steps();
    const cols = Math.max(1, this.printColumns() ?? this.printLayout().columns);
    const rows: ScheduleStep[][] = [];
    for (let i = 0; i < items.length; i += cols) {
      rows.push(items.slice(i, i + cols));
    }
    return rows;
  });

  protected readonly showDonePocket = computed(() => {
    if (!this.showDoneColumn()) {
      return false;
    }
    const slice = this.printSlice();
    if (this.mode() === 'print' && slice) {
      return slice.showPocket;
    }
    return true;
  });

  protected readonly pageBadge = computed(() => {
    const slice = this.printSlice();
    if (this.mode() === 'print' && slice && slice.pageCount > 1) {
      return `арк. ${slice.pageIndex + 1} з ${slice.pageCount}`;
    }
    return '';
  });

  protected readonly filledCount = computed(
    () => this.allSteps().filter((step) => !step.isEmpty).length,
  );

  protected readonly doneCount = computed(
    () => this.allSteps().filter((step) => !step.isEmpty && step.item.done).length,
  );

  protected onPick(index: number): void {
    this.itemPick.emit(index);
  }

  protected onToggleDone(index: number): void {
    if (!this.board().items[index]?.symbolId) {
      return;
    }
    this.toggleDone.emit(index);
  }
}
