import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { Board } from '../../../core/models';
import { DAY_NAMES, weekColumns } from '../../../core/week';
import {
  formatLabelCase,
  resolveBoardFontStack,
  resolveItemImage,
  resolveItemLabel,
  SymbolImageMap,
  SymbolLabelMap,
} from '../board-ui.types';

@Component({
  selector: 'app-week-print',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './week-print.scss',
  template: `
    @let style = board().style;
    <section
      [class.dense]="rows() >= 7"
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
                  <span>{{ format(caption, style.letterCase) }}</span>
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
}
