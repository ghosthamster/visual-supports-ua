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
import { KidReturn } from '../../kid-home/kid-return';
import { printSafeBoardColor } from '../color-contrast';
import { BoardCelebration, useCelebrationState } from '../board-celebration/board-celebration';
import { reducedMotionSignal } from '../board-motion';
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
import { computeBoardPrintLayout, firstThenHeader } from '../print-layout';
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
  imports: [SymbolCard, BoardCelebration, KidReturn],
  templateUrl: './first-then-board.html',
  styleUrl: './first-then-board.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[class.mode-show]': 'mode() === "show"',
    '[attr.data-theme]': 'style().highContrast ? "contrast" : null',
  },
})
export class FirstThenBoard implements OnDestroy {
  private readonly sound = inject(ShowSoundService, { optional: true });

  readonly board = input.required<Board>();
  readonly symbolImages = input<SymbolImageMap>({});
  readonly symbolLabels = input<SymbolLabelMap>({});
  readonly mode = input<BoardMode>('edit');

  readonly itemPick = output<number>();
  readonly toggleDone = output<number>();
  readonly resetAll = output<void>();

  private prevHighlight: number | null = null;
  private initializedHighlight = false;
  private pulseTimer: ReturnType<typeof setTimeout> | null = null;

  protected readonly reducedMotion = reducedMotionSignal();
  protected readonly pulsingIndex = signal<number | null>(null);

  protected readonly style = computed(() => this.board().style);
  /** Board canvas colour; dark custom colours are lightened in print so black text stays readable on white paper. */
  protected readonly canvasColor = computed(() => {
    const color = this.style().boardColor || '#eef5fc';
    return this.mode() === 'print' ? printSafeBoardColor(color, '#eef5fc') : color;
  });
  protected readonly fontStack = computed(() => resolveBoardFontStack(this.style().fontFamily));
  protected readonly printLayout = computed(() => computeBoardPrintLayout(this.board()));
  protected readonly cardSize = computed(() =>
    this.mode() === 'print' ? this.printLayout().effectiveSize : this.style().symbolSize,
  );

  /** Printed over the whole sheet: card width in mm, and the size of the line above. */
  protected readonly fillMm = computed(() =>
    this.mode() === 'print' ? (this.printLayout().cardMm ?? null) : null,
  );
  protected readonly headerPt = computed(() =>
    this.fillMm() === null ? null : (firstThenHeader(this.board())?.pt ?? null),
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

  protected readonly showCelebration = useCelebrationState(
    computed(() => this.board().id),
    this.mode,
    this.allDone,
  );

  constructor() {
    effect(() => {
      const nextIdx = this.highlightedNextIndex();
      if (!this.initializedHighlight) {
        this.initializedHighlight = true;
        this.prevHighlight = nextIdx;
        return;
      }
      if (nextIdx !== null && nextIdx !== this.prevHighlight && !this.reducedMotion()) {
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
    this.resetAll.emit();
  }

  ngOnDestroy(): void {
    if (this.pulseTimer !== null) {
      clearTimeout(this.pulseTimer);
      this.pulseTimer = null;
    }
  }
}
