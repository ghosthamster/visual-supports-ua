import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import {
  Board,
  BoardItem,
  BoardStyle,
  LabelPosition,
  LetterCase,
  ScheduleShowMode,
  SymbolSize,
} from '../../../core/models';
import {
  BOARD_COLOR_SWATCHES,
  BOARD_FONT_OPTIONS,
  createEmptyBoardItem,
  DEFAULT_FIRST_THEN_COLORS,
  DEFAULT_FIRST_THEN_HEADINGS,
  normalizeFontName,
  STEP_COLOR_SWATCHES,
  SYMBOL_SIZES,
} from '../board-ui.types';

export interface TokenSymbolOption {
  id: string;
  label: string;
}

@Component({
  selector: 'app-board-style-controls',
  templateUrl: './board-style-controls.html',
  styleUrl: './board-style-controls.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BoardStyleControls {
  readonly board = input.required<Board>();
  readonly availableTokenSymbols = input<TokenSymbolOption[]>([]);

  readonly boardChange = output<Board>();

  protected readonly sizes = SYMBOL_SIZES;
  protected readonly fonts = BOARD_FONT_OPTIONS;
  protected readonly boardSwatches = BOARD_COLOR_SWATCHES;
  protected readonly stepSwatches = STEP_COLOR_SWATCHES;

  protected readonly labelPositions: readonly { value: LabelPosition; labelUk: string }[] = [
    { value: 'above', labelUk: 'Зверху' },
    { value: 'below', labelUk: 'Знизу' },
    { value: 'none', labelUk: 'Без підпису' },
  ];

  protected readonly letterCases: readonly { value: LetterCase; labelUk: string }[] = [
    { value: 'upper', labelUk: 'ВЕЛИКІ' },
    { value: 'lower', labelUk: 'малі' },
    { value: 'asTyped', labelUk: 'Як написано' },
  ];

  protected readonly tokenCounts = [3, 5, 10] as const;

  protected readonly style = computed(() => this.board().style);
  protected readonly normalizedFont = computed(() => normalizeFontName(this.style().fontFamily));
  protected readonly selectedTokenSymbolId = computed(() => {
    const shape = this.style().tokenShape;
    if (!shape || shape === 'star' || shape === 'smiley') {
      return '';
    }
    return shape;
  });

  protected readonly canEditStepList = computed(
    () => this.board().type !== 'token' && this.board().type !== 'week',
  );

  protected updateStyle(patch: Partial<BoardStyle>): void {
    const current = this.board();
    this.boardChange.emit({
      ...current,
      style: { ...current.style, ...patch },
      updatedAt: Date.now(),
    });
  }

  protected updateHeader(value: string): void {
    const current = this.board();
    this.boardChange.emit({
      ...current,
      header: value,
      updatedAt: Date.now(),
    });
  }

  protected setSymbolSize(symbolSize: SymbolSize): void {
    this.updateStyle({ symbolSize });
  }

  protected setLabelPosition(labelPosition: LabelPosition): void {
    this.updateStyle({ labelPosition });
  }

  protected setLetterCase(letterCase: LetterCase): void {
    this.updateStyle({ letterCase });
  }

  protected setFontFamily(fontFamily: string): void {
    this.updateStyle({ fontFamily: normalizeFontName(fontFamily) });
  }

  protected setBoardColor(boardColor: string): void {
    this.updateStyle({ boardColor });
  }

  protected toggleHighContrast(): void {
    this.updateStyle({ highContrast: !this.style().highContrast });
  }

  protected setOrientation(orientation: 'vertical' | 'horizontal'): void {
    this.updateStyle({ orientation });
  }

  protected setShowMode(showMode: ScheduleShowMode): void {
    this.updateStyle({ showMode });
  }

  protected toggleDoneColumn(): void {
    this.updateStyle({ showDoneColumn: !this.style().showDoneColumn });
  }

  protected setTokenCount(tokenCount: number): void {
    const current = this.board();
    const items = this.resizeItems(current.items, tokenCount, 'token');
    this.boardChange.emit({
      ...current,
      items,
      style: { ...current.style, tokenCount },
      updatedAt: Date.now(),
    });
  }

  protected setTokenShape(tokenShape: string): void {
    this.updateStyle({ tokenShape });
  }

  protected setItemCount(nextCount: number): void {
    const current = this.board();
    if (current.type === 'week') return;
    const clamped = this.clampCount(current.type, nextCount);
    if (clamped === current.items.length) {
      return;
    }
    const items = this.resizeItems(current.items, clamped, current.type);
    this.boardChange.emit({
      ...current,
      items,
      updatedAt: Date.now(),
    });
  }

  protected updateItemHeading(index: number, heading: string): void {
    const current = this.board();
    const items = current.items.map((item, i) => (i === index ? { ...item, heading } : item));
    this.boardChange.emit({
      ...current,
      items,
      updatedAt: Date.now(),
    });
  }

  protected updateItemColor(index: number, color: string): void {
    const current = this.board();
    const items = current.items.map((item, i) => (i === index ? { ...item, color } : item));
    this.boardChange.emit({
      ...current,
      items,
      updatedAt: Date.now(),
    });
  }

  protected updateRewardColor(color: string): void {
    const current = this.board();
    const reward: BoardItem = current.reward
      ? { ...current.reward, color }
      : { symbolId: null, done: false, color };
    this.boardChange.emit({
      ...current,
      reward,
      updatedAt: Date.now(),
    });
  }

  protected onHeaderInput(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.updateHeader(value);
  }

  protected onFontChange(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    this.setFontFamily(value);
  }

  protected onTokenSymbolChange(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    if (value) {
      this.setTokenShape(value);
    }
  }

  protected onStepHeadingInput(index: number, event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.updateItemHeading(index, value);
  }

  private clampCount(type: Exclude<Board['type'], 'week'>, count: number): number {
    switch (type) {
      case 'firstThen':
        return Math.min(3, Math.max(2, count));
      case 'schedule':
        return Math.min(10, Math.max(3, count));
      case 'choice':
        return Math.min(4, Math.max(2, count));
      case 'token':
        return Math.min(10, Math.max(3, count));
    }
  }

  private resizeItems(items: BoardItem[], targetLength: number, type: Board['type']): BoardItem[] {
    if (items.length >= targetLength) {
      return items.slice(0, targetLength).map((item) => ({ ...item }));
    }
    const next = items.map((item) => ({ ...item }));
    for (let i = items.length; i < targetLength; i++) {
      if (type === 'firstThen') {
        next.push(
          createEmptyBoardItem(
            DEFAULT_FIRST_THEN_HEADINGS[i] ?? 'Потім',
            DEFAULT_FIRST_THEN_COLORS[i] ?? '#2f6fb8',
          ),
        );
      } else {
        next.push(createEmptyBoardItem());
      }
    }
    return next;
  }
}
