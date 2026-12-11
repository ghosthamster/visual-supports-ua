import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, input, output } from '@angular/core';
import { prefersReducedMotion } from '../board-motion';

/**
 * Calm, sensory-friendly celebration overlay shared by First-Then, Schedule, and Token boards.
 */
@Component({
  selector: 'app-board-celebration',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[class.is-reduced-motion]': 'reducedMotion',
  },
  styles: `
    :host {
      display: contents;
    }

    .celebration-overlay {
      position: absolute;
      inset: 0;
      z-index: 15;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: clamp(1rem, 3vh, 2.5rem);
      padding: clamp(1.5rem, 4vmin, 3.5rem);
      border-radius: inherit;
      background: color-mix(in srgb, var(--color-surface, #ffffff) 94%, var(--color-success, #236b3b));
      color: var(--color-text, #1c242b);
      text-align: center;
      overflow: hidden;
      animation: celebrationFadeIn 320ms var(--ease-out, ease-out) both;

      &.is-reduced-motion {
        animation: none;
      }
    }

    .celebration-stars {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: clamp(0.75rem, 2.5vw, 2.25rem);
      pointer-events: none;
    }

    .celebration-star {
      width: clamp(2.25rem, 6vmin, 5.5rem);
      height: clamp(2.25rem, 6vmin, 5.5rem);
      fill: var(--color-accent, #d97b29);
      opacity: 0.92;
      animation: calmStarFloat 2.6s ease-in-out infinite alternate;

      &:nth-child(2) {
        width: clamp(3rem, 8vmin, 7.25rem);
        height: clamp(3rem, 8vmin, 7.25rem);
        animation-delay: 240ms;
      }

      &:nth-child(3) {
        animation-delay: 480ms;
      }

      .is-reduced-motion & {
        animation: none;
      }
    }

    .celebration-heading {
      margin: 0;
      font-size: clamp(2rem, 5.5vh, 6.5rem);
      font-weight: var(--weight-extrabold, 800);
      line-height: 1.15;
      color: var(--color-text, #1c242b);
    }

    .celebration-reset-btn {
      appearance: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-height: clamp(3.75rem, 7.5vh, 6.5rem);
      padding: 0 clamp(1.75rem, 4vw, 3.5rem);
      border-radius: var(--radius-pill, 9999px);
      border: var(--border-width-card, 2px) solid var(--color-primary, #1b6b63);
      background: var(--color-primary, #1b6b63);
      color: var(--color-on-primary, #ffffff);
      font: inherit;
      font-size: clamp(1.35rem, 3.5vh, 3.25rem);
      font-weight: var(--weight-extrabold, 800);
      cursor: pointer;
      box-shadow: var(--shadow-md, 0 4px 12px rgb(0 0 0 / 12%));

      &:hover {
        opacity: 0.94;
      }

      &:active {
        transform: scale(0.97);
      }
    }

    :host-context([data-theme='contrast']) {
      .celebration-overlay {
        background: #000000;
        color: #ffea00;
        border: 4px solid #ffea00;
      }

      .celebration-star {
        fill: #ffea00;
      }

      .celebration-heading {
        color: #ffea00;
      }

      .celebration-reset-btn {
        border: 4px solid #ffea00;
        background: #000000;
        color: #ffea00;
        box-shadow: none;
      }
    }

    @keyframes celebrationFadeIn {
      from {
        opacity: 0;
        transform: scale(0.97);
      }
      to {
        opacity: 1;
        transform: scale(1);
      }
    }

    @keyframes calmStarFloat {
      from {
        transform: translateY(0) scale(0.96);
      }
      to {
        transform: translateY(-8px) scale(1.05);
      }
    }

    @media (prefers-reduced-motion: reduce) {
      .celebration-overlay,
      .celebration-star {
        animation: none !important;
        transition: none !important;
      }
    }
  `,
  template: `
    <div
      class="celebration-overlay"
      [class.is-reduced-motion]="reducedMotion"
      role="status"
      aria-live="polite"
    >
      <div class="celebration-stars" aria-hidden="true">
        <svg viewBox="0 0 64 64" class="celebration-star">
          <path d="M32 6 L39.8 22.4 L58 24.8 L44.6 37.4 L48 55.4 L32 46.6 L16 55.4 L19.4 37.4 L6 24.8 L24.2 22.4 Z" />
        </svg>
        <svg viewBox="0 0 64 64" class="celebration-star">
          <path d="M32 6 L39.8 22.4 L58 24.8 L44.6 37.4 L48 55.4 L32 46.6 L16 55.4 L19.4 37.4 L6 24.8 L24.2 22.4 Z" />
        </svg>
        <svg viewBox="0 0 64 64" class="celebration-star">
          <path d="M32 6 L39.8 22.4 L58 24.8 L44.6 37.4 L48 55.4 L32 46.6 L16 55.4 L19.4 37.4 L6 24.8 L24.2 22.4 Z" />
        </svg>
      </div>
      <h2 class="celebration-heading">{{ heading() }}</h2>
      <ng-content />
      <button type="button" class="celebration-reset-btn" (click)="resetBoard.emit()">
        {{ resetLabel() }}
      </button>
    </div>
  `,
})
export class BoardCelebration {
  private readonly document = inject(DOCUMENT);

  readonly heading = input<string>('Усе зроблено! Молодець!');
  readonly resetLabel = input<string>('Ще раз');

  readonly resetBoard = output<void>();

  protected readonly reducedMotion = prefersReducedMotion(this.document);
}
