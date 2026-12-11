import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { Board } from '../../../core/models';
import {
  BoardMode,
  resolveBoardFontStack,
  resolveItemImage,
  resolveItemLabel,
  SymbolImageMap,
  SymbolLabelMap,
} from '../board-ui.types';
import { SymbolCard } from '../symbol-card/symbol-card';

interface TokenSlot {
  index: number;
  earned: boolean;
}

export type TokenPrintSection = 'all' | 'board' | 'cutouts';

@Component({
  selector: 'app-token-board',
  imports: [SymbolCard],
  templateUrl: './token-board.html',
  styleUrl: './token-board.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TokenBoard {
  readonly board = input.required<Board>();
  readonly symbolImages = input<SymbolImageMap>({});
  readonly symbolLabels = input<SymbolLabelMap>({});
  readonly mode = input<BoardMode>('edit');
  /** Controls which section(s) render in print mode so BoardPrintPages can place cutouts on their own sheet. */
  readonly printSection = input<TokenPrintSection>('all');

  readonly toggleDone = output<number>();
  readonly rewardPick = output<void>();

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

  protected onSlotClick(index: number): void {
    if (this.mode() === 'print') {
      return;
    }
    // In both show and edit modes, clicking a token slot toggles earned state (preview in edit).
    this.toggleDone.emit(index);
  }

  protected onRewardPick(): void {
    this.rewardPick.emit();
  }
}
