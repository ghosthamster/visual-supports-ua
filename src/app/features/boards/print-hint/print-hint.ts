import { ChangeDetectionStrategy, Component, DOCUMENT, inject, input } from '@angular/core';
import { ignoresPageSize } from './page-size';

/**
 * What to choose in the browser's print window, so the sheet comes out at its real size. One per
 * page, and the page's print button names it: `aria-describedby="print-hint"`. A screen reader
 * then reads it with the button, though it stands after it.
 */
@Component({
  selector: 'app-print-hint',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'no-print', id: 'print-hint' },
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
    @if (oldSafari) {
      <strong class="old">
        Ця версія браузера може надрукувати аркуш у неправильному розмірі. Оновіть iPadOS, iOS або
        macOS чи надрукуйте з комп’ютера в іншому браузері, наприклад у Chrome.
      </strong>
    }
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
    .old {
      display: block;
      margin-top: var(--space-1);
      color: var(--color-text);
    }
  `,
})
export class PrintHint {
  readonly paper = input('A4');
  /** Only where the sheet is, or can be, landscape. */
  readonly orientation = input<'portrait' | 'landscape'>();
  protected readonly oldSafari = ignoresPageSize(inject(DOCUMENT).defaultView);
}
