import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { LabelPosition, LetterCase, SymbolSize } from '../../../core/models';
import { BoardMode, formatLabelCase, resolveBoardFontStack } from '../board-ui.types';

@Component({
  selector: 'app-symbol-card',
  templateUrl: './symbol-card.html',
  styleUrl: './symbol-card.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[class.size-s]': 'size() === "S"',
    '[class.size-m]': 'size() === "M"',
    '[class.size-l]': 'size() === "L"',
    '[class.size-xl]': 'size() === "XL"',
    '[class.mode-print]': 'mode() === "print"',
    '[class.mode-show]': 'mode() === "show"',
    '[class.high-contrast]': 'highContrast()',
    '[style.font-family]': 'resolvedFontFamily()',
  },
})
export class SymbolCard {
  readonly imageUrl = input<string | null>(null);
  readonly label = input<string>('');
  readonly labelPosition = input<LabelPosition>('below');
  readonly letterCase = input<LetterCase>('upper');
  readonly size = input<SymbolSize>('M');
  readonly heading = input<string>('');
  readonly stepColor = input<string>('');
  readonly done = input<boolean>(false);
  readonly highContrast = input<boolean>(false);
  readonly mode = input<BoardMode>('edit');
  readonly interactive = input<boolean>(true);
  readonly fontFamily = input<string>('');
  readonly emptyHint = input<string>('Обрати символ');
  readonly ariaLabel = input<string>('');
  readonly showVelcroDot = input<boolean>(false);
  /** Explicit empty-slot override (e.g. `!item.symbolId`). Falls back to imageUrl/label check. */
  readonly empty = input<boolean | null>(null);

  /** Emitted when an empty slot is tapped, or when a card is tapped in edit mode. */
  readonly pick = output<void>();
  /** Emitted when a filled card is activated in show mode. */
  readonly activate = output<void>();

  protected readonly isEmpty = computed(() => {
    const explicit = this.empty();
    if (explicit !== null) {
      return explicit;
    }
    return !this.imageUrl() && !this.label().trim();
  });

  protected readonly isInteractive = computed(
    () =>
      this.interactive() && this.mode() !== 'print' && !(this.mode() === 'show' && this.isEmpty()),
  );

  protected readonly resolvedFontFamily = computed(() =>
    this.fontFamily().trim() ? resolveBoardFontStack(this.fontFamily()) : null,
  );

  protected readonly formattedLabel = computed(() =>
    formatLabelCase(this.label().trim(), this.letterCase()),
  );

  protected readonly formattedHeading = computed(() =>
    formatLabelCase(this.heading().trim(), this.letterCase()),
  );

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
      parts.push(this.label().trim() || 'Символ');
      if (this.done()) {
        parts.push('виконано');
      }
      if (this.mode() === 'edit') {
        parts.push('натисніть, щоб змінити символ');
      } else if (this.mode() === 'show') {
        parts.push(
          this.done() ? 'натисніть, щоб зняти позначку' : 'натисніть, щоб позначити виконаним',
        );
      }
    }
    return parts.join(', ');
  });

  protected handleClick(): void {
    if (!this.isInteractive()) {
      return;
    }
    if (this.mode() === 'show') {
      if (!this.isEmpty()) {
        this.activate.emit();
      }
      return;
    }
    this.pick.emit();
  }
}
