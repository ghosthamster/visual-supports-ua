import {
  afterNextRender,
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  input,
  signal,
  viewChildren,
} from '@angular/core';
import { AppSettings, ARASAAC_ATTRIBUTION, SymbolRecord } from '../../core/models';
import {
  formatLabelCase,
  normalizeFontName,
  resolveBoardFontStack,
} from '../boards/board-ui.types';
import { fitLabel } from '../boards/label-fit';
import { PrintSheet } from '../boards/print-sheet/print-sheet';
import { Options, TracingStyle } from './activity-config';
import { ActivityLineArt } from './activity-line-art';
import { ActivityPicture } from './activity-picture';
import { LineArtStatus } from './line-art-status';
import { fontSizeFor, LETTER_SPACING } from './tracing';
import { Sheet, WORK_NOTES } from './worksheets';

const CONNECT_WIDTH_MM = 72;
const CONNECT_HEIGHT_MM = 204;
const CONNECT_DOT_MM = 3;

interface Pen {
  name: 'solid' | 'dashes' | 'edge' | 'inside';
  width: number;
  /** Radius of the dots of і, ї and of punctuation. */
  dot: number;
}

@Component({
  selector: 'app-activity-sheets',
  imports: [PrintSheet, ActivityPicture, ActivityLineArt],
  templateUrl: './activity-sheets.html',
  styleUrls: ['./activity-sheets.scss', './work-sheets.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[style.--scale]': 'scale()' },
  providers: [LineArtStatus],
})
export class ActivitySheets {
  readonly pages = input.required<Sheet[]>();
  readonly options = input.required<Options>();
  readonly settings = input<AppSettings>();
  protected readonly attribution = computed(
    () => this.settings()?.attributionText?.trim() || ARASAAC_ATTRIBUTION,
  );
  protected readonly font = computed(() => resolveBoardFontStack(this.settings()?.fontFamily));
  protected readonly workNotes = WORK_NOTES;
  protected readonly letterSpacing = LETTER_SPACING;
  protected readonly fontSizeFor = fontSizeFor;
  protected readonly lineArt = inject(LineArtStatus);
  protected readonly scale = signal(1);
  // Geometry of the line area of the connect sheet, in mm (the same as in the stylesheet).
  protected readonly connectWidth = CONNECT_WIDTH_MM;
  protected readonly connectHeight = CONNECT_HEIGHT_MM;
  protected readonly connectDot = CONNECT_DOT_MM;
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly destroy = inject(DestroyRef);

  private readonly pictures = viewChildren(ActivityPicture);
  private readonly wordOverflow = signal(false);
  private readonly outlines = viewChildren(ActivityLineArt);
  private readonly allPictures = computed(() => [...this.pictures(), ...this.outlines()]);
  /** A word of the connect sheet does not fit its row. Says nothing about other sheets. */
  readonly wordTooLong = this.wordOverflow.asReadonly();
  readonly loading = computed(() =>
    this.allPictures().some((picture) => picture.imageState() === 'loading'),
  );
  /** Pictures that could not be loaded, each once. */
  readonly missing = computed(() => {
    const records = new Map<string, SymbolRecord>();
    for (const { imageState, symbol } of this.allPictures()) {
      if (imageState() === 'failed') records.set(symbol().id, symbol());
    }
    return [...records.values()];
  });

  constructor() {
    afterRenderEffect((cleanup) => {
      const sheet = this.pages()[0];
      if (sheet?.kind !== 'connect') return;
      // A custom label can wrap differently after the selected font loads.
      const words = this.host.nativeElement.querySelectorAll<HTMLElement>('.connect-word');
      const check = () => {
        this.wordOverflow.set(
          [...words].some(
            (word) => word.offsetHeight * sheet.words.length > word.parentElement!.clientHeight,
          ),
        );
      };
      check();
      if (typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver(check);
      words.forEach((word) => observer.observe(word));
      cleanup(() => observer.disconnect());
    });

    afterNextRender(() => {
      if (typeof ResizeObserver === 'undefined') return;
      // Fit the physical A4 sheet without reflowing its contents on narrow screens.
      const observer = new ResizeObserver(([entry]) => {
        this.scale.set(Math.min(1, entry.contentRect.width / ((210 * 96) / 25.4)));
      });
      observer.observe(this.host.nativeElement);
      this.destroy.onDestroy(() => observer.disconnect());
    });
  }

  /** Loads the missing pictures again. */
  retry() {
    this.pictures().forEach((picture) => picture.retry());
    if (this.outlines().length) this.lineArt.retry();
  }

  protected format(text: string) {
    return formatLabelCase(text, this.settings()?.letterCase ?? 'asTyped');
  }

  protected label(text: string) {
    return this.options().labels ? this.format(text) : '';
  }

  /** The largest size, up to `maxPt`, at which no word of a label is cut or broken. */
  protected fit(text: string, widthMm: number, maxPt: number) {
    const font = normalizeFontName(this.settings()?.fontFamily);
    return fitLabel(this.format(text), { widthMm, font, maxPt, lines: 2 }).pt;
  }

  /**
   * The label of a card of `cell` mm. The child finds the tray by the picture, so the words never take
   * more than a third of the card: a long label gets smaller, and the tray label has it large.
   */
  protected fitCard(text: string, widthMm: number, cell: number) {
    const font = normalizeFontName(this.settings()?.fontFamily);
    const heightPt = ((cell / 3) * 72) / 25.4 / 1.1;
    const fits = ([1, 2, 3] as const).map((lines) => {
      const maxPt = Math.floor(2 * Math.min(11, heightPt / lines)) / 2;
      return fitLabel(this.format(text), {
        widthMm,
        font,
        maxPt,
        minPt: 4,
        lines,
        maxLines: lines,
      });
    });
    return Math.max(4, ...fits.filter(({ fits }) => fits).map(({ pt }) => pt));
  }

  /** Vertical centre of row `index` of `rows`, in mm from the top of the line area. */
  protected connectY(index: number, rows: number) {
    return ((index + 0.5) * CONNECT_HEIGHT_MM) / rows;
  }

  protected connectSummary(page: Extract<Sheet, { kind: 'connect' }>) {
    return (
      'Правильні лінії: ' +
      page.pictures
        .map((picture, index) => {
          const target = page.answers[index];
          return `малюнок ${index + 1} «${picture.labelUk}» — слово ${target + 1} «${page.words[target]}»`;
        })
        .join('; ')
    );
  }

  /** The lines that draw one word of the tracing sheet, from the bottom one up, in mm. */
  protected pens(style: TracingStyle, model: boolean, cap: number): Pen[] {
    if (model) return [{ name: 'solid', width: cap * 0.09, dot: cap * 0.06 }];
    if (style === 'dotted') return [{ name: 'dashes', width: cap * 0.05, dot: cap * 0.04 }];
    const width = cap * 0.17;
    return [
      { name: 'edge', width, dot: width / 2 },
      { name: 'inside', width: width - 0.6, dot: width / 2 - 0.3 },
    ];
  }

  protected range(count: number) {
    return Array.from({ length: count }, (_, index) => index + 1);
  }
}
