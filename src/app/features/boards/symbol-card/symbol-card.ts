import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  OnDestroy,
  output,
  signal,
} from '@angular/core';
import { LabelPosition, LetterCase, SymbolSize } from '../../../core/models';
import { CANCELLED_WORD, cancelledText, insteadText } from '../../../core/plan-change';
import { RepeatedTap } from '../../../core/repeated-tap';
import { MissingPictures } from '../missing-pictures';
import { CancelMark } from '../cancel-mark';
import { reducedMotionSignal } from '../board-motion';
import {
  BoardMode,
  formatLabelCase,
  normalizeFontName,
  resolveBoardFontStack,
  SYMBOL_SIZES,
} from '../board-ui.types';
import { pickReadableTextColor } from '../color-contrast';
import { emsForLines, widestWordEms } from '../label-fit';
import { filledCardText, smallPaperLabel, wordCardPt } from '../small-paper-label';

@Component({
  selector: 'app-symbol-card',
  imports: [CancelMark, NgTemplateOutlet],
  templateUrl: './symbol-card.html',
  styleUrls: ['./symbol-card.scss', './word-card.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(window:online)': 'retryPicture()',
    '[class.size-s]': 'size() === "S"',
    '[class.size-m]': 'size() === "M"',
    '[class.size-l]': 'size() === "L"',
    '[class.size-xl]': 'size() === "XL"',
    '[class.mode-print]': 'mode() === "print"',
    '[class.mode-show]': 'mode() === "show"',
    '[class.layout-horizontal]': 'layout() === "horizontal"',
    '[class.high-contrast]': 'highContrast()',
    '[attr.data-theme]': 'highContrast() ? "contrast" : null',
    '[style.font-family]': 'resolvedFontFamily()',
    '[class.sized-print]': 'printMm() !== null',
    '[style.--card-size]': 'printSizeCss()',
    '[class.has-small-paper-label]': 'printMm() === null && !!textSizes()?.labelPt',
    '[class.has-small-paper-heading]': 'printMm() === null && !!textSizes()?.headingPt',
    '[style.--card-font.pt]': 'textSizes()?.labelPt',
    '[style.--heading-font.pt]': 'textSizes()?.headingPt',
  },
})
export class SymbolCard implements OnDestroy {
  private readonly missing = inject(MissingPictures);
  readonly imageUrl = input<string | null>(null);
  readonly label = input<string>('');
  readonly labelPosition = input<LabelPosition>('below');
  readonly letterCase = input<LetterCase>('upper');
  readonly size = input<SymbolSize>('M');
  readonly heading = input<string>('');
  readonly stepColor = input<string>('');
  readonly done = input<boolean>(false);
  /** A cancelled step: crossed out, and no button in show mode. */
  readonly cancelled = input<boolean>(false);
  /** The word of the cancelled step this one stands in for: only changes what a screen reader hears. */
  readonly instead = input<string>('');
  readonly selected = input<boolean>(false);
  /** A card to choose, not a step to tick off: only changes what a screen reader hears. */
  readonly choice = input<boolean>(false);
  readonly highlighted = input<boolean>(false);
  readonly pulseOnce = input<boolean>(false);
  readonly layout = input<'vertical' | 'horizontal'>('vertical');
  readonly highContrast = input<boolean>(false);
  readonly mode = input<BoardMode>('edit');
  readonly interactive = input<boolean>(true);
  readonly fontFamily = input<string>('');
  readonly emptyHint = input<string>('Обрати символ');
  readonly ariaLabel = input<string>('');
  readonly showVelcroDot = input<boolean>(false);
  /**
   * Print only: exact card width in mm, overriding the S/M/L/XL print sizes. Used by the
   * workbook-strip and whiteboard print formats; labels scale with the card.
   */
  readonly printMm = input<number | null>(null);
  /**
   * Print only: how much the sheet is scaled for its paper (see `paperScale`). Below 1 the label
   * and heading are made bigger again, inside the same card. With `printMm` they are sized so that
   * whole words fit; null keeps the sizes of the workbook and whiteboard formats.
   */
  readonly printScale = input<number | null>(null);
  /** Explicit empty-slot override (e.g. `!item.symbolId`). Falls back to imageUrl/label check. */
  readonly empty = input<boolean | null>(null);
  /**
   * A card whose picture is gone (an imported word with no pictogram): show the label alone, with
   * no picture tile and no «?» placeholder. Has no effect on an empty slot.
   */
  readonly labelOnly = input<boolean>(false);

  /**
   * A board of words only: the word stands alone and larger, wherever the label was. A card without
   * any word keeps its picture, so that it is never blank.
   */
  readonly wordsOnly = input<boolean>(false);

  /** Emitted when an empty slot is tapped, or when a card is tapped in edit mode. */
  readonly pick = output<void>();
  /** Emitted when a filled card is activated in show mode. */
  readonly activate = output<Event>();
  private readonly taps = new RepeatedTap();

  private initializedDone = false;
  private prevDone = false;
  private animTimer: ReturnType<typeof setTimeout> | null = null;

  protected readonly reducedMotion = reducedMotionSignal();
  protected readonly justCompleted = signal(false);

  constructor() {
    effect(() => {
      const currentDone = this.done();
      if (!this.initializedDone) {
        this.initializedDone = true;
        this.prevDone = currentDone;
        return;
      }
      if (!this.prevDone && currentDone) {
        if (!this.reducedMotion()) {
          this.justCompleted.set(true);
          if (this.animTimer !== null) {
            clearTimeout(this.animTimer);
          }
          this.animTimer = setTimeout(() => {
            this.animTimer = null;
            this.justCompleted.set(false);
          }, 420);
        }
      } else if (!currentDone) {
        this.justCompleted.set(false);
      }
      this.prevDone = currentDone;
    });
  }

  protected readonly printSizeCss = computed(() => {
    const mm = this.printMm();
    return mm === null ? null : `${mm}mm`;
  });

  protected readonly isEmpty = computed(() => {
    const explicit = this.empty();
    if (explicit !== null) {
      return explicit;
    }
    return !this.imageUrl() && !this.label().trim();
  });

  /**
   * The address that did not load, mostly for want of a network. The label stands in for the
   * picture, not the browser's broken-image sign; it is asked for again once the device is online.
   */
  private readonly failedUrl = signal<string | null>(null);
  protected readonly pictureFailed = computed(
    () => !!this.imageUrl() && this.failedUrl() === this.imageUrl(),
  );

  /** `url` is the address the picture was drawn with: a late error must not hide a newer picture. */
  protected onPictureError(url: string): void {
    this.failedUrl.set(url);
    this.missing.report();
  }

  protected retryPicture(): void {
    this.failedUrl.set(null);
  }

  private readonly hasLabel = computed(
    () => this.labelPosition() !== 'none' && !!this.label().trim(),
  );

  /** Stands in for the picture where the card shows no label. */
  protected readonly missingWord = computed(() => (this.hasLabel() ? '' : this.formattedLabel()));

  protected readonly wordAlone = computed(
    () => this.wordsOnly() && !this.isEmpty() && !!this.label().trim(),
  );

  /** On paper a card without its picture is its label alone, not a label under an empty box. */
  protected readonly showsPicture = computed(
    () =>
      this.isEmpty() ||
      !(
        this.wordAlone() ||
        this.labelOnly() ||
        (this.mode() === 'print' && this.hasLabel() && this.pictureFailed())
      ),
  );

  protected readonly isInteractive = computed(
    () =>
      this.interactive() &&
      this.mode() !== 'print' &&
      !(this.mode() === 'show' && (this.isEmpty() || this.cancelled())),
  );

  protected readonly resolvedFontFamily = computed(() =>
    this.fontFamily().trim() ? resolveBoardFontStack(this.fontFamily()) : null,
  );

  protected readonly stepOnColor = computed(() => pickReadableTextColor(this.stepColor()));

  protected readonly formattedLabel = computed(() =>
    formatLabelCase(this.label().trim(), this.letterCase()),
  );

  /** Beside a small picture the word would be too small to read: the schedule shows it over the card. */
  protected readonly cancelWord = computed(() =>
    this.layout() === 'horizontal' ? '' : formatLabelCase(CANCELLED_WORD, this.letterCase()),
  );

  protected readonly formattedHeading = computed(() =>
    formatLabelCase(this.heading().trim(), this.letterCase()),
  );

  /** Print only: the size of a word that stands alone. */
  protected readonly wordPt = computed(() => {
    if (!this.wordAlone() || this.mode() !== 'print') return null;
    return wordCardPt({
      cardMm: this.cardMm(),
      font: normalizeFontName(this.fontFamily()),
      label: this.formattedLabel(),
      scale: this.printScale() ?? 1,
    });
  });

  /**
   * On the screen: how wide a box must be, in ems, for the word to take one line, two and so on, and
   * for its longest part. The styles find the largest size from it.
   */
  protected readonly wordFit = computed(() => {
    if (!this.wordAlone()) return null;
    const font = normalizeFontName(this.fontFamily());
    const label = this.formattedLabel();
    const lines = [1, 2, 3, 4].map((n) => Math.max(1, emsForLines(label, font, n)));
    return { longest: Math.max(1, widestWordEms(label, font)), lines };
  });

  private readonly cardMm = computed(
    () => this.printMm() ?? SYMBOL_SIZES.find((spec) => spec.size === this.size())!.printMm,
  );

  protected readonly textSizes = computed(() => {
    const scale = this.printScale();
    const printMm = this.printMm();
    if (this.mode() !== 'print' || scale === null || (scale >= 1 && printMm === null)) return null;
    const size = this.size();
    const card = {
      cardMm: this.cardMm(),
      font: normalizeFontName(this.fontFamily()),
      label:
        this.isEmpty() || this.wordAlone() || this.labelPosition() === 'none'
          ? ''
          : this.formattedLabel(),
      heading: this.formattedHeading(),
      labelOnly: !this.showsPicture(),
      scale,
    };
    return printMm === null ? smallPaperLabel({ ...card, size }) : filledCardText(card);
  });

  protected readonly computedAriaLabel = computed(() => {
    const explicit = this.ariaLabel().trim();
    if (explicit) {
      return explicit;
    }
    const parts: string[] = [];
    if (this.heading().trim()) {
      parts.push(this.heading().trim());
    }
    if (this.isEmpty()) {
      parts.push(this.emptyHint());
    } else {
      const label = this.label().trim() || 'Символ';
      if (this.cancelled()) {
        const captionFirst = !this.showsPicture() || this.labelPosition() === 'above';
        parts.push(cancelledText(label, captionFirst));
      } else {
        parts.push(this.instead() ? insteadText(this.instead(), label) : label);
      }
      if (this.selected()) {
        parts.push('обрано');
      } else if (this.done() && !this.cancelled()) {
        parts.push('виконано');
      }
      if (this.mode() === 'edit') {
        parts.push('натисніть, щоб змінити символ');
      } else if (this.mode() === 'show') {
        parts.push(
          this.done() || this.selected()
            ? this.choice()
              ? 'натисніть, щоб скасувати вибір'
              : 'натисніть, щоб зняти позначку'
            : this.choice()
              ? 'натисніть, щоб вибрати'
              : 'натисніть, щоб позначити виконаним',
        );
      }
    }
    return parts.join(', ');
  });

  protected handleClick(event: Event): void {
    if (!this.isInteractive()) {
      return;
    }
    if (this.mode() === 'show') {
      if (!this.isEmpty() && !this.taps.isRepeat(event)) {
        this.activate.emit(event);
      }
      return;
    }
    this.pick.emit();
  }

  ngOnDestroy(): void {
    if (this.animTimer !== null) {
      clearTimeout(this.animTimer);
      this.animTimer = null;
    }
  }
}
