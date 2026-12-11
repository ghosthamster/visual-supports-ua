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
import { Board } from '../../../core/models';
import { BoardCelebration } from '../board-celebration/board-celebration';
import { prefersReducedMotion } from '../board-motion';
import {
  BoardMode,
  resolveBoardFontStack,
  resolveItemImage,
  resolveItemLabel,
  SymbolImageMap,
  SymbolLabelMap,
} from '../board-ui.types';
import { ShowSoundService } from '../show-sound.service';
import { SymbolCard } from '../symbol-card/symbol-card';

interface TokenSlot {
  index: number;
  earned: boolean;
}

export type TokenPrintSection = 'all' | 'board' | 'cutouts';

@Component({
  selector: 'app-token-board',
  imports: [SymbolCard, BoardCelebration],
  templateUrl: './token-board.html',
  styleUrl: './token-board.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[class.mode-show]': 'mode() === "show"',
    '[attr.data-theme]': 'style().highContrast ? "contrast" : null',
  },
})
export class TokenBoard implements OnDestroy {
  private readonly document = inject(DOCUMENT);
  private readonly sound = inject(ShowSoundService, { optional: true });

  readonly board = input.required<Board>();
  readonly symbolImages = input<SymbolImageMap>({});
  readonly symbolLabels = input<SymbolLabelMap>({});
  readonly mode = input<BoardMode>('edit');
  /** Controls which section(s) render in print mode so BoardPrintPages can place cutouts on their own sheet. */
  readonly printSection = input<TokenPrintSection>('all');

  readonly toggleDone = output<number>();
  readonly rewardPick = output<void>();

  private prevEarned: boolean[] = [];
  private initializedEarned = false;
  private popTimer: ReturnType<typeof setTimeout> | null = null;

  protected readonly reducedMotion = prefersReducedMotion(this.document);
  protected readonly poppingIndices = signal<ReadonlySet<number>>(new Set());

  protected readonly style = computed(() => this.board().style);
  protected readonly fontStack = computed(() => resolveBoardFontStack(this.style().fontFamily));

  protected readonly showBoardSection = computed(
    () => this.mode() !== 'print' || this.printSection() !== 'cutouts',
  );

  protected readonly showCutoutsSection = computed(
    () => this.mode() === 'print' && this.printSection() !== 'board',
  );

  protected readonly headerText = computed(() => this.board().header?.trim() || 'Я працюю на…');

  protected readonly tokenCount = computed(() => {
    const raw = this.style().tokenCount ?? this.board().items.length;
    return raw > 0 ? raw : 5;
  });

  protected readonly tokenShape = computed(() => this.style().tokenShape || 'star');

  protected readonly tokenImageUrl = computed(() => {
    const shape = this.tokenShape();
    if (shape === 'star' || shape === 'smiley') {
      return null;
    }
    return this.symbolImages()[shape] ?? null;
  });

  protected readonly tokenShapeLabel = computed(() => {
    const shape = this.tokenShape();
    if (shape === 'star') {
      return 'зірочка';
    }
    if (shape === 'smiley') {
      return 'смайлик';
    }
    return this.symbolLabels()[shape] ?? 'жетон';
  });

  protected readonly rewardImageUrl = computed(() =>
    resolveItemImage(this.board().reward, this.symbolImages()),
  );

  protected readonly rewardLabel = computed(() =>
    resolveItemLabel(this.board().reward, this.symbolLabels()),
  );

  protected readonly rewardIsEmpty = computed(() => !this.board().reward?.symbolId);

  protected readonly slots = computed<TokenSlot[]>(() => {
    const items = this.board().items;
    const total = this.tokenCount();
    return Array.from({ length: total }, (_, index) => ({
      index,
      earned: Boolean(items[index]?.done),
    }));
  });

  protected readonly earnedCount = computed(
    () => this.slots().filter((slot) => slot.earned).length,
  );

  protected readonly showCelebration = computed(
    () => this.mode() === 'show' && this.tokenCount() > 0 && this.earnedCount() >= this.tokenCount(),
  );

  constructor() {
    effect(() => {
      const current = this.slots().map((slot) => slot.earned);
      if (!this.initializedEarned) {
        this.initializedEarned = true;
        this.prevEarned = current;
        return;
      }

      if (!this.reducedMotion) {
        const newlyEarned = new Set<number>();
        for (let i = 0; i < current.length; i++) {
          if (current[i] && !this.prevEarned[i]) {
            newlyEarned.add(i);
          }
        }
        if (newlyEarned.size > 0) {
          this.poppingIndices.set(newlyEarned);
          if (this.popTimer !== null) {
            clearTimeout(this.popTimer);
          }
          this.popTimer = setTimeout(() => {
            this.popTimer = null;
            this.poppingIndices.set(new Set());
          }, 420);
        }
      }

      this.prevEarned = current;
    });
  }

  protected onSlotClick(index: number): void {
    if (this.mode() === 'print') {
      return;
    }
    const wasEarned = Boolean(this.slots()[index]?.earned);
    if (this.mode() === 'show' && !wasEarned) {
      if (this.earnedCount() + 1 >= this.tokenCount()) {
        this.sound?.playCelebrationChime();
      } else {
        this.sound?.playStepChime();
      }
    }
    // In both show and edit modes, clicking a token slot toggles earned state (preview in edit).
    this.toggleDone.emit(index);
  }

  protected onRewardPick(): void {
    this.rewardPick.emit();
  }

  protected resetTokens(): void {
    for (const slot of this.slots()) {
      if (slot.earned) {
        this.toggleDone.emit(slot.index);
      }
    }
  }

  ngOnDestroy(): void {
    if (this.popTimer !== null) {
      clearTimeout(this.popTimer);
      this.popTimer = null;
    }
  }
}
