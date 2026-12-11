import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { Board, BoardItem } from '../../../core/models';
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
import { computeBoardPrintLayout } from '../print-layout';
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
  imports: [SymbolCard],
  templateUrl: './first-then-board.html',
  styleUrl: './first-then-board.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FirstThenBoard {
  readonly board = input.required<Board>();
  readonly symbolImages = input<SymbolImageMap>({});
  readonly symbolLabels = input<SymbolLabelMap>({});
  readonly mode = input<BoardMode>('edit');

  readonly itemPick = output<number>();
  readonly toggleDone = output<number>();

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
