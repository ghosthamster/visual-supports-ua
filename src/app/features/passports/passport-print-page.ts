import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  DOCUMENT,
  ElementRef,
  inject,
  signal,
  viewChildren,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { ARASAAC_ATTRIBUTION } from '../../core/models';
import {
  PASSPORT_IDENTITY_COLOR,
  PASSPORT_IDENTITY_TITLE,
  passportItemText,
  passportLabel,
  passportSectionMeta,
  passportSymbolIds,
  type PassportItem,
  type PassportSectionId,
} from '../../core/passport';
import { SettingsService } from '../../core/services/settings.service';
import { pickReadableTextColor } from '../boards/color-contrast';
import { PrintHint } from '../boards/print-hint/print-hint';
import { PrintSheet } from '../boards/print-sheet/print-sheet';
import { PassportData } from './passport-data';
import { paginatePassport } from './passport-pages';
import { fitPaperToScreen } from '../boards/print-sheet/fit-paper';

/** A4 print preview of «Про мене»: coloured heading bands, large pictograms, two sheets if needed. */
@Component({
  selector: 'app-passport-print-page',
  imports: [PrintHint, PrintSheet, RouterLink],
  providers: [PassportData],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './passport-print-page.html',
  styleUrl: './passport-print-page.scss',
  host: { '(window:resize)': 'checkOverflow()' },
})
export class PassportPrintPage {
  private readonly route = inject(ActivatedRoute);
  private readonly document = inject(DOCUMENT);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly destroyRef = inject(DestroyRef);
  private readonly sheetPages = viewChildren<ElementRef<HTMLElement>>('sheetPage');
  protected readonly data = inject(PassportData);

  protected readonly identityTitle = PASSPORT_IDENTITY_TITLE;
  protected readonly identityColor = PASSPORT_IDENTITY_COLOR;
  protected readonly attribution = signal<string | undefined>(undefined);
  /** Sheets whose content does not fit, by number. */
  protected readonly overflowing = signal<number[]>([]);

  protected readonly printing = signal(false);
  protected readonly label = computed(() => {
    const passport = this.data.passport();
    return passport ? passportLabel(passport) : '';
  });
  protected readonly pages = computed(() => {
    const passport = this.data.passport();
    if (!passport) return [];
    const labels = this.data.labels();
    return paginatePassport(passport, labels).map((page) => ({
      ...page,
      blocks: page.blocks.map((block) => ({
        ...block,
        meta: passportSectionMeta(block.id),
        entries: block.items.map((item) => ({
          item,
          text: passportItemText(item, labels),
        })),
      })),
    }));
  });

  constructor() {
    fitPaperToScreen();
    inject(SettingsService)
      .load()
      .then((settings) => this.attribution.set(settings.attributionText))
      .catch(() => this.attribution.set(ARASAAC_ATTRIBUTION));

    this.route.paramMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      const id = params.get('id');
      this.printing.set(false);
      if (id) void this.data.load(id);
    });

    afterRenderEffect(() => {
      this.pages();
      this.data.images();
      this.attribution();
      this.sheetPages();
      this.checkOverflow();
    });
    void this.document.fonts?.ready.then(() => {
      if (!this.destroyRef.destroyed) this.checkOverflow();
    });
  }

  protected textColor(hex: string): string {
    return pickReadableTextColor(hex) ?? '#ffffff';
  }

  protected blockTitle(id: PassportSectionId, continued: boolean): string {
    const title = passportSectionMeta(id).title;
    return continued ? `${title} (продовження)` : title;
  }

  protected pictureOf(item: PassportItem): string | undefined {
    return item.symbolId ? this.data.images().get(item.symbolId) : undefined;
  }

  protected checkOverflow(): void {
    const overflow = this.sheetPages().flatMap((ref) => {
      const sheet = ref.nativeElement;
      const number = Number(sheet.dataset['page']);
      if (!Number.isFinite(number) || !sheet.clientHeight) return [];
      return sheet.scrollHeight > sheet.clientHeight + 1 ||
        sheet.scrollWidth > sheet.clientWidth + 1
        ? [number]
        : [];
    });
    const previous = this.overflowing();
    if (overflow.length !== previous.length || overflow.some((n, i) => n !== previous[i])) {
      this.overflowing.set(overflow);
    }
  }

  protected async print(): Promise<void> {
    const passport = this.data.passport();
    if (!passport || this.printing()) return;
    this.printing.set(true);
    try {
      const images = this.element.nativeElement.querySelectorAll('img');
      const [results] = await Promise.all([
        Promise.allSettled(Array.from(images, (image) => image.decode())),
        this.document.fonts?.ready,
      ]);
      if (this.destroyRef.destroyed || this.data.passport() !== passport) return;
      this.checkOverflow();
      if (this.overflowing().length) return;
      const missing = passportSymbolIds(passport).some((id) => !this.data.images().get(id));
      if (
        (missing || results.some((result) => result.status === 'rejected')) &&
        !confirm('Не всі зображення завантажилися. Надрукувати паспорт без них?')
      )
        return;
      this.document.defaultView?.print();
    } finally {
      if (this.data.passport() === passport) this.printing.set(false);
    }
  }
}
