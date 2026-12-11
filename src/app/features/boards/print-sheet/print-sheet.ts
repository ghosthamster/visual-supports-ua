import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { ARASAAC_ATTRIBUTION } from '../../../core/models';

@Component({
  selector: 'app-print-sheet',
  templateUrl: './print-sheet.html',
  styleUrl: './print-sheet.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[class.is-last-sheet]': 'isLast()',
    '[attr.data-theme]': 'highContrast() ? "contrast" : null',
  },
})
export class PrintSheet {
  readonly attribution = input<string>(ARASAAC_ATTRIBUTION);
  readonly showCutMarks = input<boolean>(true);
  readonly showVelcroDots = input<boolean>(true);
  readonly highContrast = input<boolean>(false);
  /** Suppresses `break-after: page` on the final sheet in a multi-sheet stack. */
  readonly isLast = input<boolean>(false);
}
