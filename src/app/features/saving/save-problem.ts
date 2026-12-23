import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  DOCUMENT,
  ElementRef,
  inject,
  input,
  output,
} from '@angular/core';

/**
 * Tells the teacher that something is not saved, wherever they are on a long page: it sticks to
 * the bottom of the screen (above the phone menu). Put it last in the editor's template and show
 * it only while there is a problem.
 */
@Component({
  selector: 'app-save-problem',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p role="alert">{{ message() }}</p>
    <button type="button" class="vs-btn vs-btn--secondary" (click)="act.emit()">
      {{ action() }}
    </button>
  `,
  styles: `
    :host {
      position: sticky;
      bottom: var(--space-3);
      z-index: 5;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-2) var(--space-3);
      margin-top: var(--space-4);
      padding: var(--space-2) var(--space-3);
      border: var(--border-width) solid var(--color-danger);
      border-radius: var(--radius-md);
      background: var(--color-surface);
      color: var(--color-text);
      box-shadow: var(--shadow-md);
    }
    p {
      flex: 1 1 8rem;
      min-width: 0;
      margin: 0;
      font-weight: var(--weight-bold);
    }
    /* Below 640px the main menu is a fixed bar at the bottom of the screen. */
    @media (max-width: 639.98px) {
      :host {
        bottom: calc(var(--touch-target-min) + var(--space-4) + env(safe-area-inset-bottom, 0px));
      }
    }
  `,
})
export class SaveProblem {
  readonly message = input.required<string>();
  /** The label of the button that helps to solve it. */
  readonly action = input.required<string>();
  readonly act = output<void>();

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const document = inject(DOCUMENT);
    // It appears because of what was just typed: do not cover the field that is being typed in.
    afterNextRender(() => {
      const field = document.activeElement;
      if (!field || field === document.body) return;
      const covered = field.getBoundingClientRect().bottom > host.getBoundingClientRect().top;
      if (covered) field.scrollIntoView?.({ block: 'center' });
    });
  }
}
