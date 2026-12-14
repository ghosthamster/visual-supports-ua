import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

/** One ready-made board on the library home and in the gallery: pictures, title and type badge. */
@Component({
  selector: 'app-template-tile',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./controls.scss', './template-tile.scss'],
  template: `
    <button class="template-tile vs-card vs-card--interactive" type="button" [disabled]="disabled()" (click)="pick.emit()">
      <span class="pictures">
        @for (src of pictures(); track $index) {
          <img
            crossorigin="anonymous"
            [src]="src"
            alt=""
            width="300"
            height="300"
            loading="lazy"
            decoding="async"
            fetchpriority="low"
            (error)="hide($event)"
          />
        }
      </span>
      <span class="copy">
        <strong>{{ title() }}</strong>
        <span class="badge">{{ badge() }}</span>
        @if (steps()) {
          <small class="steps">{{ steps() }}</small>
        }
      </span>
    </button>
  `,
})
export class TemplateTile {
  readonly title = input.required<string>();
  readonly badge = input.required<string>();
  readonly pictures = input.required<readonly string[]>();
  /** Optional extra line, e.g. «7 кроків». */
  readonly steps = input('');
  readonly disabled = input(false);
  readonly pick = output<void>();

  protected hide(event: Event): void {
    (event.target as HTMLElement).hidden = true;
  }
}
