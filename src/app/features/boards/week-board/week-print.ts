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
import { fitLabel, type LabelBox, type LabelFit, labelLines, widestWordEms } from '../label-fit';
import { wordsPt } from '../small-paper-label';

/** Words only: kept free over and under the word, for the velcro dot; for «Скасовано» too, more. */
const DOT_ROOM_MM = 7;
const CANCELLED_ROOM_MM = 10;

/**
 * Room for a label beside the velcro dot: the 268 mm sheet and its 1 mm gaps shared by the days, less
 * the day's border, the card's padding and the label's own.
 */
function labelWidthMm(days: number, highContrast: boolean): number {
  const border = highContrast ? 1.3 : 0.4;
  return (268 - (days - 1)) / days - 2 * (border + 1 + 3.2);
}

/** As small as a word that stands alone may get (`fitWord`). */
const LONG_WORD_FLOOR_PT = 6;

/** A label that does not fit: at least no word of it is split, where a smaller size prevents that. */
function wholeWords(text: string, box: LabelBox, fit: LabelFit): LabelFit {
  if (fit.fits) return fit;
  const widthPt = (box.widthMm * 72) / 25.4;
  const pt = Math.floor((widthPt / widestWordEms(text, box.font)) * 2) / 2;
  if (pt >= fit.pt || pt < LONG_WORD_FLOOR_PT) return fit;
  return { ...fit, pt, fits: labelLines(text, box.font, box.widthMm, pt) <= fit.lines };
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
              @let alone = style.wordsOnly && caption;
              <div class="week-card" [class.above]="!alone && style.labelPosition === 'above'">
                @if (alone) {
                  @let text = format(caption, style.letterCase);
                  @let size = fitWord(text, isCancelled(item));
                  <span
                    class="word"
                    [class.cancelled]="isCancelled(item)"
                    [style.font-size.pt]="size.pt"
                    [style.--lines]="size.lines"
                    >{{ text }}</span
                  >
                  @if (isCancelled(item)) {
                    &ngsp;<b class="cancel-word">{{ format(cancelledWord, style.letterCase) }}</b>
                  }
                } @else if (image(item, symbolImages()); as src) {
                  <div class="picture" [class.cancelled]="isCancelled(item)">
                    <img crossorigin="anonymous" [src]="src" [alt]="caption || 'Символ'" />
                    @if (isCancelled(item)) {
                      <app-cancel-mark [word]="format(cancelledWord, style.letterCase)" />
                    }
                  </div>
                }
                @if (!alone && caption && style.labelPosition !== 'none') {
                  @let text = format(caption, style.letterCase);
                  @let size = fit(text);
                  <span
                    [class.cut]="!size.fits"
                    [style.font-size.pt]="size.pt"
                    [style.--lines]="size.lines"
                    >{{ text }}</span
                  >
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

  /** A word that stands alone has the whole card, less the velcro dot's height over and under it. */
  protected fitWord(text: string, cancelled: boolean): { pt: number; lines: number } {
    const { fontFamily, highContrast } = this.board().style;
    // The day's borders, its name and the note (week-print.scss); then the card's border and padding.
    const cards = 160 - 2 * (highContrast ? 1.3 : 0.4) - 8 - (this.hasNotes() ? 11.5 : 0);
    const card = cards / this.rows() - (highContrast ? 0.8 : 0.3) - 0.6;
    const heightMm = card - (cancelled ? CANCELLED_ROOM_MM : DOT_ROOM_MM);
    const pt = wordsPt(text, normalizeFontName(fontFamily), {
      // The label's own 3.2 mm at each side are free here: the dot is lower than the word.
      widthMm: labelWidthMm(this.columns().length, highContrast) + 6,
      heightMm,
      maxPt: 24,
      floorPt: 6,
    });
    // A text too long even at the smallest size may use the free room before it is cut, but never
    // the place of «Скасовано».
    const lines = Math.floor(((card - (cancelled ? 8.5 : 1)) * 72) / 25.4 / (pt * 1.15));
    return { pt, lines };
  }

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
    if (!dense) return wholeWords(text, box, fitLabel(text, box));
    // A short row: a third line takes the picture's room, so only a text that would be cut gets it.
    const two = fitLabel(text, { ...box, maxLines: 2 });
    if (two.fits) return two;
    const three = fitLabel(text, box);
    return three.fits ? three : wholeWords(text, box, two);
  }
}
