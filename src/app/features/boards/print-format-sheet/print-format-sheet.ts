import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import {
  DEFAULT_FIRST_THEN_COLORS,
  DEFAULT_FIRST_THEN_HEADINGS,
  resolveBoardFontStack,
  resolveItemImage,
  resolveItemLabel,
  SymbolImageMap,
  SymbolLabelMap,
} from '../board-ui.types';
import { isCancelled, stepNumbers } from '../../../core/plan-change';
import { FormatPageSpec, STRIP_GAP_MM, STRIP_WIDTH_MM, WB_BODY_WIDTH_MM } from '../print-formats';
import { SymbolCard } from '../symbol-card/symbol-card';
import { PrintToken } from './print-token';

@Component({
  selector: 'app-print-format-sheet',
  imports: [SymbolCard, PrintToken],
  templateUrl: './print-format-sheet.html',
  styleUrl: './print-format-sheet.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[style.font-family]': 'fontStack()',
    '[style.gap.mm]': 'stripGap',
  },
})
export class PrintFormatSheet {
  readonly page = input.required<FormatPageSpec>();
  readonly symbolImages = input<SymbolImageMap>({});
  readonly symbolLabels = input<SymbolLabelMap>({});
  readonly showCutMarks = input(true);
  readonly showVelcroDots = input(true);

  protected readonly stripGap = STRIP_GAP_MM;
  protected readonly workbook = computed(() => this.page().kind === 'strips');
  protected readonly width = computed(() => (this.workbook() ? STRIP_WIDTH_MM : WB_BODY_WIDTH_MM));
  protected readonly board = computed(() => this.page().board);
  protected readonly style = computed(() => this.board().style);
  protected readonly fontStack = computed(() => resolveBoardFontStack(this.style().fontFamily));
  protected readonly tokenShape = computed(() => this.style().tokenShape || 'star');

  private readonly numbers = computed(() => stepNumbers(this.board().items));
  protected readonly panels = computed(() =>
    this.page().panels.map((panel) => ({
      ...panel,
      cells: panel.indices.map((index) => {
        const board = this.board();
        const item = index < 0 ? board.reward : board.items[index];
        const firstThen = board.type === 'firstThen';
        let color = item?.color;
        if (!color && firstThen) color = DEFAULT_FIRST_THEN_COLORS[index];
        if (!color && index < 0) color = '#d97b29';
        if (!color && board.type === 'choice') color = '#7a4eb8';
        return {
          index,
          number: this.numbers()[index],
          image: resolveItemImage(item, this.symbolImages()),
          label: resolveItemLabel(item, this.symbolLabels()),
          heading:
            index < 0
              ? ''
              : item?.heading?.trim() || (firstThen ? DEFAULT_FIRST_THEN_HEADINGS[index] : ''),
          color: color ?? '',
          empty: !item?.symbolId,
          cancelled: isCancelled(item),
        };
      }),
    })),
  );
}
