import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  OnDestroy,
  output,
  signal,
} from '@angular/core';
import { Board, BoardItem } from '../../../core/models';
import { prefersReducedMotion } from '../board-motion';
import {
  BoardMode,
  DEFAULT_FIRST_THEN_COLORS,
  DEFAULT_FIRST_THEN_HEADINGS,
  resolveBoardFontStack,
  resolveItemImage,
  resolveItemLabel,
  SymbolImageMap,
  SymbolLabelMap,
} from '../board-ui.types';
import { BoardCelebration } from '../board-celebration/board-celebration';
import { computeBoardPrintLayout } from '../print-layout';
import { ShowSoundService } from '../show-sound.service';
import { SymbolCard } from '../symbol-card/symbol-card';

interface FirstThenStep {
  index: number;
  item: BoardItem;
  heading: string;
  color: string;
  imageUrl: string | null;
  label: string;
  isEmpty: boolean;
}

@Component({
  selector: 'app-first-then-board',
  imports: [SymbolCard, BoardCelebration],
  templateUrl: './first-then-board.html',
  styleUrl: './first-then-board.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[class.mode-show]': 'mode() === "show"',
    '[attr.data-theme]': 'style().highContrast ? "contrast" : null',
  },
})
export class FirstThenBoard implements OnDestroy {
  private readonly document = inject(DOCUMENT);
  private readonly sound = inject(ShowSoundService, { optional: true });

  readonly board = input.required<Board>();
  readonly symbolImages = input<SymbolImageMap>({});
  readonly symbolLabels = input<SymbolLabelMap>({});
  readonly mode = input<BoardMode>('edit');

  readonly itemPick = output<number>();
  readonly toggleDone = output<number>();

  private prevHighlight: number | null = null;
  private initializedHighlight = false;
  private pulseTimer: ReturnType<typeof setTimeout> | null = null;

  protected readonly reducedMotion = prefersReducedMotion(this.document);
  protected readonly pulsingIndex = signal<number | null>(null);

  protected readonly style = computed(() => this.board().style);
  protected readonly fontStack = computed(() => resolveBoardFontStack(this.style().fontFamily));
  protected readonly printLayout = computed(() => computeBoardPrintLayout(this.board()));
  protected readonly cardSize = computed(() =>
    this.mode() === 'print' ? this.printLayout().effectiveSize : this.style().symbolSize,
  );

  protected readonly steps = computed<FirstThenStep[]>(() => {
    const items = this.board().items;
    const images = this.symbolImages();
    const labels = this.symbolLabels();
    return items.map((item, index) => ({
      index,
      item,
      heading: item.heading?.trim() || DEFAULT_FIRST_THEN_HEADINGS[index] || 'Потім',
      color: item.color || DEFAULT_FIRST_THEN_COLORS[index] || '#2f6fb8',
      imageUrl: resolveItemImage(item, images),
      label: resolveItemLabel(item, labels),
      isEmpty: !item.symbolId,
    }));
  });

  /**
   * In show mode, once «Спочатку» (or any earlier step) is done, highlight the next undone step.
   */
  protected readonly highlightedNextIndex = computed<number | null>(() => {
    if (this.mode() !== 'show') {
      return null;
    }
    const filled = this.steps().filter((s) => !s.isEmpty);
    const hasDoneBefore = filled.some((s) => s.item.done);
    if (!hasDoneBefore) {
      return null;
    }
    const nextUndone = filled.find((s) => !s.item.done);
    return nextUndone ? nextUndone.index : null;
  });

  protected readonly allDone = computed(() => {
    if (this.mode() !== 'show') {
      return false;
    }
    const filled = this.steps().filter((s) => !s.isEmpty);
    return filled.length > 0 && filled.every((s) => s.item.done);
  });

  constructor() {
    effect(() => {
      const nextIdx = this.highlightedNextIndex();
      if (!this.initializedHighlight) {
        this.initializedHighlight = true;
        this.prevHighlight = nextIdx;
        return;
      }
      if (nextIdx !== null && nextIdx !== this.prevHighlight && !this.reducedMotion) {
        this.pulsingIndex.set(nextIdx);
        if (this.pulseTimer !== null) {
          clearTimeout(this.pulseTimer);
        }
        this.pulseTimer = setTimeout(() => {
          this.pulseTimer = null;
          this.pulsingIndex.set(null);
        }, 780);
      } else if (nextIdx === null) {
        this.pulsingIndex.set(null);
      }
      this.prevHighlight = nextIdx;
    });
  }

  protected onPick(index: number): void {
    this.itemPick.emit(index);
  }

  protected onToggleDone(index: number): void {
    const target = this.board().items[index];
    if (!target?.symbolId) {
      return;
    }
    if (this.mode() === 'show' && !target.done) {
      const remainingUndone = this.steps().filter((s) => !s.isEmpty && !s.item.done).length;
      if (remainingUndone <= 1) {
        this.sound?.playCelebrationChime();
      } else {
        this.sound?.playStepChime();
      }
    }
    this.toggleDone.emit(index);
  }

  protected resetAllDone(): void {
    for (const step of this.steps()) {
      if (!step.isEmpty && step.item.done) {
        this.toggleDone.emit(step.index);
      }
    }
  }

  ngOnDestroy(): void {
    if (this.pulseTimer !== null) {
      clearTimeout(this.pulseTimer);
      this.pulseTimer = null;
    }
  }
}
