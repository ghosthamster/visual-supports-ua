import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { Board, BoardItem } from '../../../core/models';
import { RepeatedTap } from '../../../core/repeated-tap';
import { printSafeBoardColor } from '../color-contrast';
import {
  BoardMode,
  resolveBoardFontStack,
  resolveItemImage,
  resolveItemLabel,
  SymbolImageMap,
  SymbolLabelMap,
} from '../board-ui.types';
import { computeBoardPrintLayout } from '../print-layout';
import { ShowSoundService } from '../show-sound.service';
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
  host: {
    '[class.mode-show]': 'mode() === "show"',
    '[attr.data-theme]': 'style().highContrast ? "contrast" : null',
  },
})
export class ChoiceBoard {
  private readonly sound = inject(ShowSoundService, { optional: true });
  /**
   * One for the whole board: the line above the cards changes with the choice and moves them, so the
   * second tap of a double tap may land on another card or on «Обрати інше».
   */
  private readonly taps = new RepeatedTap();

  readonly board = input.required<Board>();
  readonly symbolImages = input<SymbolImageMap>({});
  readonly symbolLabels = input<SymbolLabelMap>({});
  readonly mode = input<BoardMode>('edit');

  readonly itemPick = output<number>();
  readonly toggleDone = output<number>();
  readonly resetAll = output<void>();
  readonly choiceSelect = output<number | null>();

  protected readonly style = computed(() => this.board().style);
  /** Board canvas colour; dark custom colours are lightened in print so black text stays readable on white paper. */
  protected readonly canvasColor = computed(() => {
    const color = this.style().boardColor || '#f5effb';
    return this.mode() === 'print' ? printSafeBoardColor(color, '#f5effb') : color;
  });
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

  protected readonly selectedOption = computed<ChoiceOption | null>(() => {
    if (this.mode() !== 'show') {
      return null;
    }
    return this.options().find((opt) => !opt.isEmpty && opt.item.done) ?? null;
  });

  protected onPick(index: number): void {
    this.itemPick.emit(index);
  }

  protected onToggleDone(index: number, event: Event): void {
    const target = this.board().items[index];
    if (!target?.symbolId) {
      return;
    }
    if (this.mode() === 'show') {
      if (this.taps.isRepeat(event, index)) return;
      if (!target.done) {
        this.sound?.playStepChime();
        this.choiceSelect.emit(index);
      } else {
        this.choiceSelect.emit(null);
      }
      return;
    }
    this.toggleDone.emit(index);
  }

  protected clearSelection(event: Event): void {
    if (this.taps.isRepeat(event, 'reset')) return;
    this.resetAll.emit();
  }
}
