import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { HideBrokenPicture } from '../../core/hide-broken-picture';
import { ARASAAC_ATTRIBUTION, LabelPosition, LetterCase } from '../../core/models';
import { PrintSheet } from '../boards/print-sheet/print-sheet';
import {
  CardFont,
  CardSetItem,
  CardSize,
  FITZGERALD_KEY,
  formatCardLabel,
  getFitzgeraldSpecForGroup,
  resolveCardFontStack,
} from './card-sets.data';
import { paginateCards } from './card-sets.print';

@Component({
  selector: 'app-card-sets-print-pages',
  imports: [HideBrokenPicture, PrintSheet],
  templateUrl: './card-sets-print-pages.html',
  styleUrl: './card-sets-print-pages.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(window:online)': 'forgetAbsent()' },
})
export class CardSetsPrintPages {
  readonly cards = input.required<readonly CardSetItem[]>();
  readonly setTitle = input<string>('');
  readonly size = input<CardSize>('M');
  readonly labelPosition = input<LabelPosition>('below');
  readonly letterCase = input<LetterCase>('upper');
  readonly font = input<CardFont>('Nunito');
  readonly coloredBorder = input<boolean>(false);
  readonly keyring = input<boolean>(false);
  readonly attribution = input<string>(ARASAAC_ATTRIBUTION);

  protected readonly pages = computed(() =>
    paginateCards(this.cards(), this.size()).map((page) => {
      const groups = new Set(page.cards.map((card) => card.fitzgeraldGroup));
      return { ...page, legend: FITZGERALD_KEY.filter((spec) => groups.has(spec.group)) };
    }),
  );
  protected readonly fontStack = computed(() => resolveCardFontStack(this.font()));

  /**
   * Addresses of the pictures that did not load. The sheets know them before the list on the
   * screen, whose pictures wait until they are scrolled to.
   */
  readonly failed = signal<ReadonlySet<string>>(new Set());

  protected loaded(url: string, loaded: boolean): void {
    if (this.failed().has(url) !== loaded) return;
    const failed = new Set(this.failed());
    if (loaded) failed.delete(url);
    else failed.add(url);
    this.failed.set(failed);
  }

  /**
   * A card switched off has no picture here that would be asked for again. When it comes back, its
   * picture loads anew, so it must not count as missing until that fails too.
   */
  protected forgetAbsent(): void {
    const present = new Set(this.cards().map(({ imageUrl }) => imageUrl));
    this.failed.update((failed) => new Set([...failed].filter((url) => present.has(url))));
  }

  protected formatLabel(label: string): string {
    return formatCardLabel(label, this.letterCase());
  }

  protected borderColorFor(card: CardSetItem): string | null {
    return this.coloredBorder() ? getFitzgeraldSpecForGroup(card.fitzgeraldGroup).color : null;
  }
}
