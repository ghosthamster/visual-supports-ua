import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { Board } from '../../../core/models';
import { CANCELLED_WORD, isCancelled } from '../../../core/plan-change';
import { DAY_NAMES, weekColumns } from '../../../core/week';
import {
  formatLabelCase,
  normalizeFontName,
  resolveBoardFontStack,
  resolveItemImage,
  resolveItemLabel,
  SymbolImageMap,
  SymbolLabelMap,
} from '../board-ui.types';
import { CancelMark } from '../cancel-mark';
import { fitLabel, type LabelBox, type LabelFit } from '../label-fit';

/**
 * Room for a label beside the velcro dot: the 268 mm sheet and its 1 mm gaps shared by the days, less
 * the day's border, the card's padding and the label's own.
 */
function labelWidthMm(days: number, highContrast: boolean): number {
  const border = highContrast ? 1.3 : 0.4;
  return (268 - (days - 1)) / days - 2 * (border + 1 + 3.2);
}

@Component({
  selector: 'app-week-print',
  imports: [CancelMark],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './week-print.scss',
  template: `
    @let style = board().style;
    <section
      [class.has-notes]="hasNotes()"
      [style.font-family]="font()"
      [style.--rows]="rows()"
      [style.--days]="columns().length"
    >
      <h2>{{ board().title }}</h2>
      <div class="week-grid">
        @for (column of columns(); track column.index) {
          <div class="print-day">
            <h3>{{ names[column.index] }}</h3>
            <p>{{ column.note }}</p>
            @for (item of column.items; track $index) {
              @let caption = label(item, symbolLabels());
              <div class="week-card" [class.above]="style.labelPosition === 'above'">
                @if (image(item, symbolImages()); as src) {
                  <div class="picture" [class.cancelled]="isCancelled(item)">
                    <img crossorigin="anonymous" [src]="src" [alt]="caption || 'Символ'" />
                    @if (isCancelled(item)) {
                      <app-cancel-mark [word]="format(cancelledWord, style.letterCase)" />
                    }
                  </div>
                }
                @if (caption && style.labelPosition !== 'none') {
                  @let text = format(caption, style.letterCase);
                  @let size = fit(text);
                  <span [style.font-size.pt]="size.pt" [style.--lines]="size.lines">{{
                    text
                  }}</span>
                }
                <i class="velcro-dot" aria-hidden="true"></i>
              </div>
            }
          </div>
        }
      </div>
    </section>
  `,
})
export class WeekPrint {
  readonly board = input.required<Board>();
  readonly symbolImages = input<SymbolImageMap>({});
  readonly symbolLabels = input<SymbolLabelMap>({});
  protected readonly names = DAY_NAMES;
  protected readonly label = resolveItemLabel;
  protected readonly image = resolveItemImage;
  protected readonly format = formatLabelCase;
  protected readonly isCancelled = isCancelled;
  protected readonly cancelledWord = CANCELLED_WORD;
  protected readonly font = computed(() => resolveBoardFontStack(this.board().style.fontFamily));
  protected readonly columns = computed(() => weekColumns(this.board()));
  /** The note row takes space only when some day has a note. */
  protected readonly hasNotes = computed(() => this.columns().some((day) => !!day.note));
  protected readonly rows = computed(() =>
    Math.max(3, ...this.columns().map((day) => day.items.length)),
  );

  /** Fewer lessons leave room for bigger labels; narrow columns and long words need smaller ones. */
  protected fit(text: string): LabelFit {
    const rows = this.rows();
    const dense = rows >= 7;
    const style = this.board().style;
    const box: LabelBox = {
      widthMm: labelWidthMm(this.columns().length, style.highContrast),
      font: normalizeFontName(style.fontFamily),
      maxPt: dense ? 8 : Math.min(13, 60 / rows),
      lines: rows === 3 ? 3 : 2,
    };
    if (!dense) return fitLabel(text, box);
    // A short row: a third line takes the picture's room, so only a text that would be cut gets it.
    const two = fitLabel(text, { ...box, maxLines: 2 });
    if (two.fits) return two;
    const three = fitLabel(text, box);
    return three.fits ? three : two;
  }
}
