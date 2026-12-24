import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { Board, ScheduleShowMode } from '../../../core/models';
import { printSafeBoardColor } from '../color-contrast';
import { BoardCelebration, useCelebrationState } from '../board-celebration/board-celebration';
import {
  BoardMode,
  resolveBoardFontStack,
  resolveItemImage,
  resolveItemLabel,
  SymbolImageMap,
  SymbolLabelMap,
} from '../board-ui.types';
import { computeBoardPrintLayout, ScheduleSliceSpec } from '../print-layout';
import { computeScheduleFocusState } from '../schedule-show';
import { ShowSoundService } from '../show-sound.service';
import { SymbolCard } from '../symbol-card/symbol-card';
import { VoiceIcon } from '../voice-icon';
import { ScheduleNowNext, ScheduleStep } from './schedule-now-next';
import { ScheduleStepMode } from './schedule-step-mode';

@Component({
  selector: 'app-schedule-board',
  imports: [
    NgTemplateOutlet,
    SymbolCard,
    BoardCelebration,
    ScheduleNowNext,
    ScheduleStepMode,
    VoiceIcon,
  ],
  templateUrl: './schedule-board.html',
  styleUrls: ['./schedule-board.scss', './schedule-listen.scss'],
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
  /** Play the teacher's recording of this step without ticking it; null when the view has moved to
   * another step. */
  readonly hear = output<number | null>();
  readonly resetAll = output<void>();

  protected readonly style = computed(() => this.board().style);
  /** Board canvas colour; dark custom colours are lightened in print so black text stays readable on white paper. */
  protected readonly canvasColor = computed(() => {
    const color = this.style().boardColor || '#edf7f1';
    return this.mode() === 'print' ? printSafeBoardColor(color, '#edf7f1') : color;
  });
  protected readonly fontStack = computed(() => resolveBoardFontStack(this.style().fontFamily));
  protected readonly orientation = computed(() =>
    this.mode() === 'print' && this.printLayout().oneSheet
      ? 'horizontal'
      : (this.style().orientation ?? 'vertical'),
  );
  protected readonly showDoneColumn = computed(() => Boolean(this.style().showDoneColumn));
  protected readonly scheduleShowMode = computed<ScheduleShowMode>(
    () => this.style().showMode ?? 'all',
  );
  protected readonly isNowNextMode = computed(
    () => this.mode() === 'show' && this.scheduleShowMode() === 'nowNext',
  );
  protected readonly isStepMode = computed(
    () => this.mode() === 'show' && this.scheduleShowMode() === 'step',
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
    let filledRank = 0;
    return this.board().items.map((item, index) => {
      const isEmpty = !item.symbolId;
      return {
        index,
        filledNumber: isEmpty ? null : ++filledRank,
        item,
        imageUrl: resolveItemImage(item, images),
        label: resolveItemLabel(item, labels),
        isEmpty,
        status: statuses[index] ?? 'empty',
      };
    });
  });

  protected readonly steps = computed<ScheduleStep[]>(() => {
    const all = this.allSteps();
    const slice = this.printSlice();
    if (this.mode() !== 'print' || !slice) {
      return all;
    }
    return all.slice(slice.start, slice.end);
  });

  /** Every row of the full list then keeps a place for the listen button. */
  protected readonly hasVoice = computed(
    () => this.mode() === 'show' && this.filledSteps().some((step) => step.item.recordingId),
  );

  protected readonly filledSteps = computed(() => this.allSteps().filter((step) => !step.isEmpty));

  protected readonly currentStep = computed<ScheduleStep | null>(() => {
    const idx = this.focusState().currentIndex;
    return idx === null ? null : (this.allSteps()[idx] ?? null);
  });

  protected readonly nextStep = computed<ScheduleStep | null>(() => {
    const idx = this.focusState().nextIndex;
    return idx === null ? null : (this.allSteps()[idx] ?? null);
  });

  protected readonly allDone = computed(() => this.mode() === 'show' && this.focusState().allDone);

  protected readonly showCelebration = useCelebrationState(
    computed(() => this.board().id),
    this.mode,
    this.allDone,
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
    this.resetAll.emit();
  }
}
