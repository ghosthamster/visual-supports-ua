import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/** What to choose in the browser's print window, so the sheet comes out at its real size. */
@Component({
  selector: 'app-print-hint',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'no-print' },
  template: `
    У вікні друку виберіть формат {{ paper()
    }}{{
      orientation() === 'landscape'
        ? ', альбомну орієнтацію'
        : orientation() === 'portrait'
          ? ', книжкову орієнтацію'
          : ''
    }}
    і масштаб <strong>100&nbsp;% («Фактичний розмір»)</strong>. Вимкніть «Підігнати» й колонтитули.
  `,
  styles: `
    /* A row of its own under the buttons of a wrapping toolbar. */
    :host {
      display: block;
      flex: 1 1 100%;
      min-width: 0;
      color: var(--color-text-muted);
      overflow-wrap: anywhere;
    }
  `,
})
export class PrintHint {
  readonly paper = input('A4');
  /** Only where the sheet is, or can be, landscape. */
  readonly orientation = input<'portrait' | 'landscape'>();
}
