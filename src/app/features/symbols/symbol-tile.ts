import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import type { SymbolRecord } from '../../core/models';
import { SymbolImage } from './symbol-image';

/** Large tappable tile: picture above a Ukrainian label. Give it a saved symbol or a remote URL. */
@Component({
  selector: 'app-symbol-tile',
  imports: [SymbolImage],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button
      type="button"
      class="tile"
      [attr.aria-label]="'Обрати: ' + shown()"
      (click)="chosen.emit()"
    >
      <span class="pic">
        @if (symbol(); as record) {
          <app-symbol-image [symbol]="record" />
        } @else {
          <img crossorigin="anonymous" [src]="src()" alt="" loading="lazy" />
        }
      </span>
      <span class="cap" [class.blank]="!label().trim()">{{ shown() }}</span>
    </button>
  `,
  styles: `
    :host {
      display: block;
    }
    .tile {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 0.5rem;
      width: 100%;
      min-height: var(--touch-target-min, 56px);
      padding: 0.5rem;
      border: var(--border-width-card, 2px) solid var(--color-card-border, #c9d1da);
      border-radius: var(--radius-lg, 16px);
      background: var(--color-card-bg, #fff);
      color: inherit;
      font: inherit;
      cursor: pointer;
    }
    .tile:focus-visible {
      outline: var(--focus-ring-width, 3px) solid var(--color-focus-ring, #1a56db);
      outline-offset: var(--focus-ring-offset, 2px);
    }
    .pic {
      display: block;
      width: 100%;
      aspect-ratio: var(--symbol-tile-ratio, 1);
      /* The ratio decides the height, not the picture inside. */
      min-height: 0;
      max-height: var(--symbol-tile-picture-max, none);
      overflow: hidden;
      border-radius: var(--radius-md, 12px);
      background: var(--color-pictogram-bg, #fff);
    }
    img {
      display: block;
      width: 100%;
      height: 100%;
      object-fit: contain;
    }
    .cap {
      font-family: var(--font-board, Nunito, sans-serif);
      font-size: var(--symbol-tile-font, var(--text-lg, 1.25rem));
      font-weight: 800;
      line-height: 1.2;
      overflow-wrap: anywhere;
    }
    .blank {
      color: var(--color-text-muted, #4a5563);
      font-weight: 400;
      font-style: italic;
    }
  `,
})
export class SymbolTile {
  readonly label = input('');
  readonly src = input('');
  readonly symbol = input<SymbolRecord>();
  readonly chosen = output<void>();

  protected readonly shown = computed(() => this.label().trim() || 'без підпису');
}
