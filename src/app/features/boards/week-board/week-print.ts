import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { Board } from '../../../core/models';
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
import { fitLabel, type LabelFit } from '../label-fit';

/**
 * Room for a label beside the velcro dot: the 268 mm sheet and its 1 mm gaps shared by the days, less
 * the day's border (1.3 mm in high contrast), the card's padding and the label's own.
 */
function labelWidthMm(days: number): number {
  return (268 - (days - 1)) / days - 2 * (1.3 + 1 + 3.2);
}

@Component({
  selector: 'app-week-print',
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
                  <img crossorigin="anonymous" [src]="src" [alt]="caption || 'Символ'" />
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
    const size = fitLabel(text, {
      widthMm: labelWidthMm(this.columns().length),
      font: normalizeFontName(this.board().style.fontFamily),
      maxPt: dense ? 8 : Math.min(13, 60 / rows),
      lines: rows === 3 ? 3 : 2,
    });
    // A text that is cut anyway must not also take the picture's room in a short row.
    return dense && !size.fits ? { ...size, lines: 2 } : size;
  }
}
