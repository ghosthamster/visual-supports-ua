import { ChangeDetectionStrategy, Component, input, signal } from '@angular/core';

/**
 * A few small stars that fly out of the card (or the «Готово!» text) it sits in, once, in about
 * 600 ms. Purely decorative: hidden from assistive technology and drawn only when the visitor
 * has not asked for reduced motion. The parent must be `position: relative`.
 */
@Component({
  selector: 'app-feedback-burst',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true', '[class.big]': 'big()', '(animationend)': 'over.set(true)' },
  // The stars are removed once they have flown: invisible ones would still widen the scrollable
  // area of the stage around them.
  template: `
    @if (!over()) {
      @for (angle of angles(); track angle) {
        <i [style.--a]="angle + 'deg'"></i>
      }
    }
  `,
  styles: `
    :host {
      display: none;
      position: absolute;
      inset: 0;
      z-index: 2;
      pointer-events: none;
      --r: 4rem;
      --size: 1.15rem;
    }
    :host(.big) {
      --r: 6rem;
      --size: 1.6rem;
    }
    i {
      position: absolute;
      top: 50%;
      left: 50%;
      width: var(--size);
      height: var(--size);
      margin: calc(var(--size) / -2);
      background: var(--color-success);
      clip-path: polygon(
        50% 0%,
        61% 35%,
        98% 35%,
        68% 57%,
        79% 91%,
        50% 70%,
        21% 91%,
        32% 57%,
        2% 35%,
        39% 35%
      );
    }
    i:nth-child(even) {
      background: var(--color-step-4-border);
    }
    @media (prefers-reduced-motion: no-preference) {
      :host {
        display: block;
      }
      /* Inside a card the stars are clipped to its rounded corners, so they never add scroll. */
      :host(:not(.big)) {
        overflow: hidden;
        border-radius: inherit;
      }
      i {
        animation: fly 600ms var(--ease-out, ease-out) both;
      }
    }
    @keyframes fly {
      from {
        opacity: 1;
        transform: rotate(var(--a)) translateY(0) scale(0.3);
      }
      70% {
        opacity: 1;
      }
      to {
        opacity: 0;
        transform: rotate(var(--a)) translateY(calc(var(--r) * -1)) rotate(calc(var(--a) * -1))
          scale(1);
      }
    }
  `,
})
export class FeedbackBurst {
  /** A bigger burst for the end of a round. */
  readonly big = input(false);
  protected readonly over = signal(false);
  protected readonly angles = (): number[] => (this.big() ? BIG : SMALL);
}

const SMALL = [0, 60, 120, 180, 240, 300];
const BIG = [0, 36, 72, 108, 144, 180, 216, 252, 288, 324];
