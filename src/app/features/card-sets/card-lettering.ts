import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DOCUMENT,
  inject,
  input,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { LetterCase } from '../../core/models';
import {
  CARD_FONT_OPTIONS,
  type CardFont,
  formatCardLabel,
  loadCardSetsPrintSettings,
  resolveCardFontStack,
} from './card-sets.data';

/** Letters and font of a printed kit. They start as on the printed card sets and are not stored. */
export function cardLettering() {
  const saved = loadCardSetsPrintSettings(storage());
  const letterCase = signal<LetterCase>(saved.letterCase);
  const font = signal<CardFont>(saved.font);
  return {
    letterCase,
    font,
    fontStack: computed(() => resolveCardFontStack(font())),
    format: (text: string) => formatCardLabel(text, letterCase()),
  };
}

function storage(): Storage | null {
  try {
    return inject(DOCUMENT).defaultView?.localStorage ?? null;
  } catch {
    // Accessing localStorage can throw when site data is blocked.
    return null;
  }
}

/** The two choices for `cardLettering`, as items of the row of controls. */
@Component({
  selector: 'app-card-lettering',
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { style: 'display: contents' },
  styleUrl: './print-kit.scss',
  template: `
    <label>
      Літери
      <select
        class="vs-control"
        [ngModel]="lettering().letterCase()"
        (ngModelChange)="lettering().letterCase.set($event)"
      >
        <option value="upper">ВЕЛИКІ</option>
        <option value="lower">малі</option>
        <option value="asTyped">Як у реченні</option>
      </select>
    </label>
    <label>
      Шрифт
      <select
        class="vs-control"
        [ngModel]="lettering().font()"
        (ngModelChange)="lettering().font.set($event)"
      >
        @for (option of fonts; track option.value) {
          <option [value]="option.value">{{ option.labelUk }}</option>
        }
      </select>
    </label>
  `,
})
export class CardLettering {
  readonly lettering = input.required<ReturnType<typeof cardLettering>>();
  protected readonly fonts = CARD_FONT_OPTIONS;
}
