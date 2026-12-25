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
import { RepeatedTap } from '../../../core/repeated-tap';
import { KidReturn } from '../../kid-home/kid-return';
import { printSafeBoardColor } from '../color-contrast';
import { BoardCelebration, useCelebrationState } from '../board-celebration/board-celebration';
import { reducedMotionSignal } from '../board-motion';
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
import { textEms, widestWordEms } from '../label-fit';
import { boardPaper, paperScale } from '../print-layout';
import { MissingPictures } from '../missing-pictures';
import { ShowSoundService } from '../show-sound.service';
import { SymbolCard } from '../symbol-card/symbol-card';

interface TokenSlot {
  index: number;
  earned: boolean;
}

export type TokenPrintSection = 'all' | 'board' | 'cutouts';

@Component({
  selector: 'app-token-board',
  imports: [SymbolCard, BoardCelebration, KidReturn],
  templateUrl: './token-board.html',
  styleUrl: './token-board.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(window:online)': 'failedTokenUrl.set(null)',
    '[class.mode-show]': 'mode() === "show"',
    '[attr.data-theme]': 'style().highContrast ? "contrast" : null',
  },
})
export class TokenBoard implements OnDestroy {
  private readonly sound = inject(ShowSoundService, { optional: true });

  readonly board = input.required<Board>();
  readonly symbolImages = input<SymbolImageMap>({});
  readonly symbolLabels = input<SymbolLabelMap>({});
  readonly mode = input<BoardMode>('edit');
  /** Controls which section(s) render in print mode so BoardPrintPages can place cutouts on their own sheet. */
  readonly printSection = input<TokenPrintSection>('all');

  readonly toggleDone = output<number>();
  readonly rewardPick = output<void>();
  readonly resetAll = output<void>();

  private readonly missing = inject(MissingPictures);
  private readonly taps = new RepeatedTap();
  private prevEarned: boolean[] = [];
  private initializedEarned = false;
  private popTimer: ReturnType<typeof setTimeout> | null = null;

  protected readonly reducedMotion = reducedMotionSignal();
  protected readonly poppingIndices = signal<ReadonlySet<number>>(new Set());

  protected readonly style = computed(() => this.board().style);
  /** Board canvas colour; dark custom colours are lightened in print so black text stays readable on white paper. */
  protected readonly canvasColor = computed(() => {
    const color = this.style().boardColor || '#fdf6e7';
    return this.mode() === 'print' ? printSafeBoardColor(color, '#fdf6e7') : color;
  });
  protected readonly fontStack = computed(() => resolveBoardFontStack(this.style().fontFamily));

  protected readonly showBoardSection = computed(
    () => this.mode() !== 'print' || this.printSection() !== 'cutouts',
  );

  protected readonly showCutoutsSection = computed(
    () => this.mode() === 'print' && this.printSection() !== 'board',
  );

  protected readonly printScale = computed(() => paperScale(boardPaper(this.board())));

  protected readonly headerText = computed(() => this.board().header?.trim() || 'Я працюю на…');

  protected readonly tokenCount = computed(() => {
    const raw = this.style().tokenCount ?? this.board().items.length;
    return raw > 0 ? raw : 5;
  });

  protected readonly tokenShape = computed(() => this.style().tokenShape || 'star');

  /** The address of the token picture that did not load: a star stands in for it. */
  protected readonly failedTokenUrl = signal<string | null>(null);

  protected onTokenError(): void {
    this.failedTokenUrl.set(this.tokenImageUrl());
    this.missing.report();
  }

  protected readonly tokenImageUrl = computed(() => {
    const shape = this.tokenShape();
    if (shape === 'star' || shape === 'smiley') {
      return null;
    }
    const url = this.symbolImages()[shape] ?? null;
    return url === this.failedTokenUrl() ? null : url;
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

  /** How long the reward's name is: its size on the child's screen follows from this. */
  protected readonly rewardFit = computed(() => {
    const { letterCase, fontFamily } = this.style();
    const font = normalizeFontName(fontFamily);
    const label = formatLabelCase(this.rewardLabel().trim(), letterCase);
    return {
      word: Math.max(1, widestWordEms(label, font)),
      // A text with four times the letters gets letters half as large in the same place.
      share: 1 / Math.sqrt(Math.max(1, textEms(label, font))),
    };
  });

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

  protected readonly allEarned = computed(
    () => this.mode() === 'show' && this.tokenCount() > 0 && this.earnedCount() >= this.tokenCount(),
  );

  protected readonly showCelebration = useCelebrationState(
    computed(() => this.board().id),
    this.mode,
    this.allEarned,
  );

  constructor() {
    effect(() => {
      const current = this.slots().map((slot) => slot.earned);
      if (!this.initializedEarned) {
        this.initializedEarned = true;
        this.prevEarned = current;
        return;
      }

      if (!this.reducedMotion()) {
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

  protected onSlotClick(index: number, event: Event): void {
    if (this.mode() === 'print') {
      return;
    }
    if (this.mode() === 'show' && this.taps.isRepeat(event, index)) return;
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
    this.resetAll.emit();
  }

  ngOnDestroy(): void {
    if (this.popTimer !== null) {
      clearTimeout(this.popTimer);
      this.popTimer = null;
    }
  }
}
