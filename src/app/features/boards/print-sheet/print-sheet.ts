import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { ARASAAC_ATTRIBUTION, PaperSize, PrintFormat } from '../../../core/models';
import { paperScale } from '../print-layout';

@Component({
  selector: 'app-print-sheet',
  imports: [NgTemplateOutlet],
  templateUrl: './print-sheet.html',
  styleUrl: './print-sheet.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[class.is-last-sheet]': 'isLast()',
    '[class.shared-page]': 'sharedPage()',
    '[class.match-print-layout]': 'matchPrintLayout()',
    '[attr.data-format]': 'format()',
    '[attr.data-paper]': 'paper()',
    '[style.--paper-scale]': 'scale()',
    '[attr.data-theme]': 'highContrast() ? "contrast" : null',
  },
})
export class PrintSheet {
  readonly attribution = input<string>(ARASAAC_ATTRIBUTION);
  /** Whose sheet it is: printed small on the line above the attribution, where nothing else is. */
  readonly owner = input<string>('');
  readonly showCutMarks = input<boolean>(true);
  readonly showVelcroDots = input<boolean>(true);
  readonly highContrast = input<boolean>(false);
  /** Suppresses `break-after: page` on the final sheet in a multi-sheet stack. */
  readonly isLast = input<boolean>(false);
  /** Physical format: `whiteboard` is A4 landscape (named @page), the others A4 portrait. */
  readonly format = input<PrintFormat>('a4');
  /** Sheet size: the A4-designed sheet is scaled to it when printing (see `paperScale`). */
  readonly paper = input<PaperSize>('a4');
  /**
   * For a print job of different boards: the sheet asks for no page of its own, and a landscape one
   * prints turned on a portrait page. Safari and many printers take one paper size and orientation
   * for the whole job.
   */
  readonly sharedPage = input<boolean>(false);
  /** When true, screen preview uses the exact inner printable dimensions (186×272mm) and footer box as print. */
  readonly matchPrintLayout = input<boolean>(false);

  protected readonly scale = computed(() => paperScale(this.paper()));
}
