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
import { computeBoardPrintLayout } from '../print-layout';
import { SymbolCard } from '../symbol-card/symbol-card';

interface ChoiceOption {
  index: number;
  item: BoardItem;
  imageUrl: string | null;
  label: string;
  isEmpty: boolean;
}

@Component({
  selector: 'app-choice-board',
  imports: [SymbolCard],
  templateUrl: './choice-board.html',
  styleUrl: './choice-board.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ChoiceBoard {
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

  protected readonly gridCols = computed(() => {
    if (this.mode() === 'print') {
      return this.printLayout().columns;
    }
    return this.board().items.length === 3 ? 3 : 2;
  });

  protected readonly headerText = computed(() => this.board().header?.trim() || 'Я хочу...');

  protected readonly options = computed<ChoiceOption[]>(() => {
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
