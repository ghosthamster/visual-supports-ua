import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { Board, BoardItem } from '../../../core/models';
import { BoardCelebration } from '../board-celebration/board-celebration';
import {
  BoardMode,
  resolveBoardFontStack,
  resolveItemImage,
  resolveItemLabel,
  SymbolImageMap,
  SymbolLabelMap,
} from '../board-ui.types';
import { computeBoardPrintLayout, ScheduleSliceSpec } from '../print-layout';
import { computeScheduleFocusState, ScheduleStepStatus } from '../schedule-show';
import { ShowSoundService } from '../show-sound.service';
import { SymbolCard } from '../symbol-card/symbol-card';

interface ScheduleStep {
  index: number;
  item: BoardItem;
  imageUrl: string | null;
  label: string;
  isEmpty: boolean;
  status: ScheduleStepStatus;
}

@Component({
  selector: 'app-schedule-board',
  imports: [SymbolCard, BoardCelebration],
  templateUrl: './schedule-board.html',
  styleUrl: './schedule-board.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[class.mode-show]': 'mode() === "show"',
    '[attr.data-theme]': 'style().highContrast ? "contrast" : null',
  },
})
export class ScheduleBoard {
  private readonly sound = inject(ShowSoundService, { optional: true });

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
  protected readonly scheduleShowMode = computed(() => this.style().showMode ?? 'all');
  protected readonly isNowNextMode = computed(
    () => this.mode() === 'show' && this.scheduleShowMode() === 'nowNext',
  );
  protected readonly printLayout = computed(() => computeBoardPrintLayout(this.board()));
  protected readonly cardSize = computed(() =>
    this.mode() === 'print' ? this.printLayout().effectiveSize : this.style().symbolSize,
  );

  protected readonly focusState = computed(() => computeScheduleFocusState(this.board().items));

  protected readonly allSteps = computed<ScheduleStep[]>(() => {
    const images = this.symbolImages();
    const labels = this.symbolLabels();
    const statuses = this.focusState().statuses;
    return this.board().items.map((item, index) => ({
      index,
      item,
      imageUrl: resolveItemImage(item, images),
      label: resolveItemLabel(item, labels),
      isEmpty: !item.symbolId,
      status: statuses[index] ?? 'empty',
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

  protected readonly filledSteps = computed(() => this.allSteps().filter((step) => !step.isEmpty));

  protected readonly currentStep = computed<ScheduleStep | null>(() => {
    const idx = this.focusState().currentIndex;
    return idx === null ? null : (this.allSteps()[idx] ?? null);
  });

  protected readonly nextStep = computed<ScheduleStep | null>(() => {
    const idx = this.focusState().nextIndex;
    return idx === null ? null : (this.allSteps()[idx] ?? null);
  });

  protected readonly showCelebration = computed(
    () => this.mode() === 'show' && this.focusState().allDone,
  );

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

  protected readonly filledCount = computed(() => this.focusState().filledCount);

  protected readonly doneCount = computed(() => this.focusState().doneCount);

  protected onPick(index: number): void {
    this.itemPick.emit(index);
  }

  protected onToggleDone(index: number): void {
    const target = this.board().items[index];
    if (!target?.symbolId) {
      return;
    }
    if (this.mode() === 'show' && !target.done) {
      const remaining = this.filledCount() - this.doneCount();
      if (remaining <= 1) {
        this.sound?.playCelebrationChime();
      } else {
        this.sound?.playStepChime();
      }
    }
    this.toggleDone.emit(index);
  }

  protected resetAllDone(): void {
    for (const step of this.allSteps()) {
      if (!step.isEmpty && step.item.done) {
        this.toggleDone.emit(step.index);
      }
    }
  }
}
