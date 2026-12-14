import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DOCUMENT,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { type Line, paperLayout } from './paper-layout';
import {
  clampField,
  COLOURS,
  DEFAULTS,
  FIELDS,
  type NumericField,
  PAPER_KEY,
  type PaperOptions,
  parseOptions,
  PRESETS,
  TYPES,
} from './paper-options';

function path(lines: Line[]): string {
  return lines.map(({ x1, y1, x2, y2 }) => `M${x1} ${y1}L${x2} ${y2}`).join('');
}

@Component({
  selector: 'app-paper-page',
  imports: [FormsModule, NgTemplateOutlet],
  templateUrl: './paper-page.html',
  styleUrl: './paper-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[attr.data-format]': "options().size + '-' + options().orientation" },
})
export class PaperPage {
  private readonly window = inject(DOCUMENT).defaultView;
  protected readonly types = TYPES;
  protected readonly colours = COLOURS;
  protected readonly presets = PRESETS;
  protected readonly options = signal(this.load());
  protected readonly pages = computed(() => Array.from({ length: this.options().pages }));
  protected readonly sheet = computed(() => {
    const layout = paperLayout(this.options());
    return {
      ...layout,
      main: path(layout.main),
      bold: path(layout.bold),
      guides: path(layout.guides),
      dashed: path(layout.dashed),
      // Round caps on zero-length segments keep even a 3 mm dot grid in one SVG path.
      dots: layout.dots.map(({ x, y }) => `M${x} ${y}h0`).join(''),
    };
  });

  protected update(changes: Partial<PaperOptions>) {
    this.options.update((current) => ({ ...current, ...changes }));
    try {
      this.window?.localStorage.setItem(PAPER_KEY, JSON.stringify(this.options()));
    } catch {
      // Printing still works when browser storage is unavailable.
    }
  }

  protected numberField(key: NumericField) {
    return { $implicit: key, field: FIELDS[key], value: this.options()[key] };
  }

  // Allow incomplete input while typing (for example the first digit of 10).
  protected editNumber(key: NumericField, input: HTMLInputElement) {
    if (input.validity.valid && input.value) this.update({ [key]: input.valueAsNumber });
  }

  protected setNumber(key: NumericField, input: HTMLInputElement) {
    const value = Number.isFinite(input.valueAsNumber)
      ? clampField(key, input.valueAsNumber)
      : this.options()[key];
    input.value = String(value);
    if (this.options()[key] !== value) this.update({ [key]: value });
  }

  protected print() {
    this.window?.print();
  }

  private load(): PaperOptions {
    try {
      return parseOptions(this.window?.localStorage.getItem(PAPER_KEY) ?? null);
    } catch {
      return { ...DEFAULTS };
    }
  }
}
