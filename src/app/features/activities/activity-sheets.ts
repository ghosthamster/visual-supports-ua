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
import { AppSettings, ARASAAC_ATTRIBUTION } from '../../core/models';
import { formatLabelCase, resolveBoardFontStack } from '../boards/board-ui.types';
import { PrintSheet } from '../boards/print-sheet/print-sheet';
import { Options } from './activity-config';
import { ActivityLineArt } from './activity-line-art';
import { ActivityPicture } from './activity-picture';
import { LineArtStatus } from './line-art-status';
import { LETTER_SPACING } from './tracing';
import { Sheet } from './worksheets';

const CONNECT_WIDTH_MM = 72;
const CONNECT_HEIGHT_MM = 204;
const CONNECT_DOT_MM = 3;

@Component({
  selector: 'app-activity-sheets',
  imports: [PrintSheet, ActivityPicture, ActivityLineArt],
  templateUrl: './activity-sheets.html',
  styleUrl: './activity-sheets.scss',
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
  protected readonly letterSpacing = LETTER_SPACING;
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
  readonly connectPrintHint = computed(() => {
    if (this.wordOverflow()) {
      return 'Підпис не вміщується в рядку. Скоротіть його в бібліотеці або виберіть інший малюнок.';
    }
    const states = this.pictures().map((picture) => picture.imageState());
    if (states.includes('failed')) {
      return 'Не вдалося завантажити всі малюнки. Оновіть сторінку або замініть відсутні малюнки.';
    }
    return states.includes('loading') ? 'Завантажуємо малюнки…' : '';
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

  protected format(text: string) {
    return formatLabelCase(text, this.settings()?.letterCase ?? 'asTyped');
  }

  protected label(text: string) {
    return this.options().labels ? this.format(text) : '';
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

  protected range(count: number) {
    return Array.from({ length: count }, (_, index) => index + 1);
  }
}
