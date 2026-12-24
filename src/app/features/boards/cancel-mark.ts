import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/**
 * One calm line across the picture of a cancelled step, and the word for it. It lies over the
 * nearest positioned element, so it changes no size, on the screen or on paper. Its colours are fixed:
 * a pictogram has a white tile in every theme.
 */
@Component({
  selector: 'app-cancel-mark',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg viewBox="0 0 100 100" aria-hidden="true" focusable="false">
      <path class="halo" d="M10 90 90 10" />
      <path d="M10 90 90 10" />
    </svg>
    @if (word()) {
      <!-- The spaces keep the word apart from the caption for a screen reader. -->
      &ngsp;<span>{{ word() }}</span
      >&ngsp;
    }
  `,
  styles: `
    :host {
      position: absolute;
      inset: 0;
      container-type: size;
      display: flex;
      align-items: flex-end;
      justify-content: center;
      pointer-events: none;
    }
    svg {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
    }
    path {
      fill: none;
      stroke: #1c242b;
      stroke-width: 4;
      stroke-linecap: round;
    }
    .halo {
      stroke: #ffffff;
      stroke-width: 9;
    }
    span {
      position: relative;
      padding: 0.05em 0.35em;
      border: 0.08em solid #1c242b;
      border-radius: 0.3em;
      background: #ffffff;
      color: #1c242b;
      font-size: min(13cqi, 34cqb);
      font-weight: 800;
      line-height: 1.2;
      white-space: nowrap;
      print-color-adjust: exact;
      -webkit-print-color-adjust: exact;
    }
  `,
})
export class CancelMark {
  /** Without it the mark is only the line: the word stands beside the card. */
  readonly word = input('');
}
