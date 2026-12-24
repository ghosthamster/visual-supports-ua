import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  input,
  output,
  viewChild,
} from '@angular/core';
import type { ChildProfile } from '../../core/models';

/** The child a board or a story belongs to, beside its title. Shown only where there are profiles. */
@Component({
  selector: 'app-profile-field',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host {
      display: block;
    }
    label {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-1) var(--space-3);
      font-weight: var(--weight-bold);
    }
    select {
      flex: 1 1 11rem;
      min-width: 0;
      max-width: 24rem;
    }
  `,
  template: `
    <label>
      Профіль дитини
      <select #select class="vs-control" (change)="picked.emit(select.value || undefined)">
        <option value="" [selected]="!selected()">Без профілю</option>
        @for (profile of profiles(); track profile.id) {
          <option [value]="profile.id" [selected]="profile.id === selected()">
            {{ profile.displayName }}
          </option>
        }
      </select>
    </label>
  `,
})
export class ProfileField {
  readonly profiles = input.required<readonly ChildProfile[]>();
  readonly value = input<string>();
  readonly picked = output<string | undefined>();
  private readonly select = viewChild.required<ElementRef<HTMLSelectElement>>('select');
  protected readonly selected = computed(
    () => this.profiles().find(({ id }) => id === this.value())?.id,
  );

  focus(): void {
    this.select().nativeElement.focus();
  }
}

/** The stored item with another child, or with none. */
export function withChild<T extends { childProfileId?: string }>(item: T, id?: string): T {
  const next = { ...item };
  if (id) next.childProfileId = id;
  else delete next.childProfileId;
  return next;
}
