import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import type { BoardType } from '../../core/models';

@Component({
  selector: 'app-template-illustration',
  host: { '[class]': 'type()', '[class.compact]': 'compact()', 'aria-hidden': 'true' },
  templateUrl: './template-illustration.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host {
      display: grid;
      place-items: center;
      min-height: 8rem;
      position: relative;
      background: var(--color-step-2-bg, #dff3ec);
      color: var(--color-step-2-text, #245e51);
    }
    :host(.schedule) {
      background: var(--color-step-3-bg, #e2efff);
      color: var(--color-step-3-text, #2e5684);
    }
    :host(.token) {
      background: var(--color-step-4-bg, #fff1ce);
      color: var(--color-step-4-text, #704811);
    }
    :host(.choice) {
      background: var(--color-step-1-bg, #f9e7ef);
      color: var(--color-step-1-text, #7f405e);
    }
    svg {
      width: min(82%, 12rem);
    }
    :host::after {
      content: '+';
      position: absolute;
      top: 10px;
      right: 10px;
      width: 30px;
      text-align: center;
      font: 600 24px/30px var(--font-ui, system-ui);
      border-radius: 50%;
      color: var(--primary);
      background: var(--surface);
    }
    :host(.compact) {
      min-height: 3.5rem;
      padding: var(--space-1, 4px) var(--space-2, 8px);
    }
    :host(.compact)::after {
      display: none;
    }
    :host(.compact) svg {
      width: min(100%, 6rem);
      height: auto;
    }
    @media (max-width: 37rem) {
      :host {
        min-height: 6rem;
      }
      :host(.compact) {
        min-height: 3.25rem;
      }
      :host::after {
        display: none;
      }
      svg {
        width: 100%;
      }
    }
  `,
})
export class TemplateIllustration {
  readonly type = input.required<BoardType>();
  readonly compact = input(false);
}
