import { ChangeDetectionStrategy, Component, input, model } from '@angular/core';

export interface FilterChip<T extends string> {
  id: T;
  title: string;
  count: number;
}

/** One-of-many section filter: the ready boards and the ready stories. */
@Component({
  selector: 'app-filter-chips',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./controls.scss', './filter-chips.scss'],
  template: `
    <div class="chips" role="group" [attr.aria-label]="label()">
      @for (chip of chips(); track chip.id) {
        <button
          type="button"
          class="chip"
          [attr.aria-pressed]="value() === chip.id"
          [class.is-active]="value() === chip.id"
          (click)="value.set(chip.id)"
        >
          {{ chip.title }} <span class="count">{{ chip.count }}</span>
        </button>
      }
    </div>
  `,
})
export class FilterChips<T extends string> {
  readonly label = input.required<string>();
  readonly chips = input.required<readonly FilterChip<T>[]>();
  readonly value = model.required<T>();
}
