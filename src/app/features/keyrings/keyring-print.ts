import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import type { KeyringCard, KeyringHoleCorner, KeyringSet } from '../../core/keyring';
import { ARASAAC_ATTRIBUTION } from '../../core/models';
import { formatCardLabel, resolveCardFontStack } from '../card-sets/card-sets.data';
import {
  holeBand,
  holeCentre,
  holeCornerFor,
  KEYRING_CORNER_RADIUS_MM,
  KEYRING_CROP_MARK_MM,
  KEYRING_HOLE_BAND_MM,
  KEYRING_HOLE_DIAMETER_MM,
  KEYRING_PADDING_MM,
  KEYRING_SIZE_LABEL,
  KEYRING_SIZE_MM,
  keyringCutLines,
  keyringGrid,
  keyringLabelPt,
  type KeyringPage,
  paginateKeyrings,
} from './keyring-layout';
import { fitPaperToScreen } from '../boards/print-sheet/fit-paper';

/** One printed side of a card: its content and the hole mark, in the frame of the sheet. */
interface Panel {
  readonly card: KeyringCard;
  readonly role: 'front' | 'back';
  readonly corner: KeyringHoleCorner;
  readonly heightMm: number;
  /** The back of a folded card is printed upside down, so it reads upright once folded. */
  readonly rotate: boolean;
}

@Component({
  selector: 'app-keyring-print',
  imports: [NgTemplateOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './keyring-print.html',
  styleUrl: './keyring-print.scss',
})
export class KeyringPrint {
  readonly set = input.required<KeyringSet>();
  /** Object URLs of the card pictures by symbol id. */
  readonly images = input.required<ReadonlyMap<string, string>>();
  readonly attribution = input<string>(ARASAAC_ATTRIBUTION);
  protected readonly failedUrls = signal(new Set<string>());

  protected readonly grid = computed(() => keyringGrid(this.set().size, this.set().sides));
  protected readonly lines = computed(() => keyringCutLines(this.grid()));
  protected readonly pages = computed(() =>
    paginateKeyrings(this.set().cards, this.set().size, this.set().sides),
  );
  protected readonly fontStack = computed(() => resolveCardFontStack(this.set().fontFamily));
  protected readonly crop = KEYRING_CROP_MARK_MM;
  protected readonly holeDiameter = KEYRING_HOLE_DIAMETER_MM;
  protected readonly holeBand = KEYRING_HOLE_BAND_MM;
  protected readonly padding = KEYRING_PADDING_MM;
  protected readonly radius = KEYRING_CORNER_RADIUS_MM;

  constructor() {
    fitPaperToScreen();
  }

  protected panels(page: KeyringPage, card: KeyringCard): Panel[] {
    const { sides, holeCorner, size } = this.set();
    const height = KEYRING_SIZE_MM[size].heightMm;
    if (sides === 'fold') {
      return [
        {
          card,
          role: 'back',
          corner: holeCornerFor(holeCorner, sides, 'back'),
          heightMm: height,
          rotate: true,
        },
        { card, role: 'front', corner: holeCorner, heightMm: height, rotate: false },
      ];
    }
    return [
      {
        card,
        role: page.side === 'back' ? 'back' : 'front',
        // A back page is seen from the other side, so its hole sits in the mirrored corner.
        corner: holeCornerFor(holeCorner, sides, page.side === 'back' ? 'back' : 'front'),
        heightMm: height,
        rotate: false,
      },
    ];
  }

  protected centre(panel: Panel) {
    return holeCentre(panel.corner, this.grid().cardWidthMm, panel.heightMm);
  }

  protected band(panel: Panel): 'top' | 'bottom' | null {
    return holeBand(panel.corner);
  }

  protected image(card: KeyringCard): string | undefined {
    const url = card.symbolId ? this.images().get(card.symbolId) : undefined;
    return url && !this.failedUrls().has(url) ? url : undefined;
  }

  imageFailed(...urls: string[]): void {
    this.failedUrls.update((failed) => new Set([...failed, ...urls]));
  }

  protected text(card: KeyringCard): string {
    return formatCardLabel(card.label, this.set().letterCase);
  }

  /** The label is the whole card on a back, and on a front without a picture. */
  protected bigLabel(panel: Panel): boolean {
    return panel.role === 'back' || !this.image(panel.card);
  }

  protected fontPt(panel: Panel): number {
    const role = panel.role === 'back' ? 'back' : this.image(panel.card) ? 'front' : 'only';
    return keyringLabelPt(this.set().size, role, this.text(panel.card), this.set().fontFamily);
  }

  protected sideLabel(page: KeyringPage): string {
    return page.side === 'back'
      ? 'зворотний бік'
      : page.side === 'fold'
        ? 'картки для складання'
        : this.set().sides === 'duplex'
          ? 'лицьовий бік'
          : '';
  }

  protected pageLabel(page: KeyringPage): string {
    const side = this.sideLabel(page);
    return `Аркуш ${page.sheet + 1} із ${page.sheetCount}${side ? ', ' + side : ''}`;
  }

  protected sizeLabel(): string {
    return KEYRING_SIZE_LABEL[this.set().size];
  }
}
