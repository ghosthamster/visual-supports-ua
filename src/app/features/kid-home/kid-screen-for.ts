import { ChangeDetectionStrategy, Component, inject, output } from '@angular/core';
import { KidScreenChoice } from './kid-screen-choice';

/** «Для кого екран»: the common child screen or that of one child. The page provides the choice. */
@Component({
  selector: 'app-kid-screen-for',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: '../library/controls.scss',
  styles: `
    :host {
      display: block;
      min-width: 0;
      max-width: 100%;
    }
    select {
      max-width: 100%;
      text-overflow: ellipsis;
    }
  `,
  template: `
    <label>
      <span>Для кого екран</span>
      <select (change)="choose($any($event.target).value)">
        <option value="" [selected]="!choice.child()">Спільний екран</option>
        @for (option of choice.options(); track option.id) {
          <option [value]="option.id" [selected]="option.id === choice.child()">
            {{ option.label }}
          </option>
        }
      </select>
    </label>
  `,
})
export class KidScreenFor {
  protected readonly choice = inject(KidScreenChoice);
  readonly changed = output<void>();

  protected choose(child: string): void {
    this.choice.choose(child);
    this.changed.emit();
  }
}
