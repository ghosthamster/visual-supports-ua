import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/** A token piece (star, smiley or a symbol picture) that fills its host box. */
@Component({
  host: { '[class.hc]': 'highContrast()' },
  selector: 'app-print-token',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 100%;
      height: 100%;
    }
    svg,
    img {
      width: 86%;
      height: 86%;
      display: block;
    }
    img {
      object-fit: contain;
    }
    .star {
      fill: #f6b728;
      stroke: #c77b09;
      stroke-width: 3;
      stroke-linejoin: round;
    }
    .smiley-bg {
      fill: #ffd54f;
      stroke: #c77b09;
      stroke-width: 3;
    }
    .smiley-feature {
      fill: #2b2118;
    }
    .smiley-mouth {
      fill: none;
      stroke: #2b2118;
      stroke-width: 4;
      stroke-linecap: round;
    }
    :host(.hc) :is(.star, .smiley-bg) {
      fill: #ffffff;
      stroke: #000000;
      stroke-width: 4;
    }
    :host(.hc) .smiley-feature {
      fill: #000000;
    }
    :host(.hc) .smiley-mouth {
      stroke: #000000;
    }
  `,
  template: `
    @if (imageUrl()) {
      <img crossorigin="anonymous" [src]="imageUrl()!" [alt]="alt()" />
    } @else if (shape() === 'smiley') {
      <svg viewBox="0 0 64 64" aria-hidden="true">
        <circle cx="32" cy="32" r="28" class="smiley-bg" />
        <circle cx="22" cy="25" r="3.5" class="smiley-feature" />
        <circle cx="42" cy="25" r="3.5" class="smiley-feature" />
        <path d="M19 37 Q32 50 45 37" class="smiley-mouth" />
      </svg>
    } @else {
      <svg viewBox="0 0 64 64" aria-hidden="true">
        <path
          class="star"
          d="M32 6 L39.8 22.4 L58 24.8 L44.6 37.4 L48 55.4 L32 46.6 L16 55.4 L19.4 37.4 L6 24.8 L24.2 22.4 Z"
        />
      </svg>
    }
  `,
})
export class PrintToken {
  readonly shape = input<string>('star');
  readonly imageUrl = input<string | null>(null);
  readonly alt = input<string>('жетон');
  /** Monochrome black-on-white pieces for high-contrast boards. */
  readonly highContrast = input<boolean>(false);
}
