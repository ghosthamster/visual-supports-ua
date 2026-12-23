import { ChangeDetectionStrategy, Component, effect, inject, input, signal } from '@angular/core';
import { SymbolLibraryService } from '../../core/services/symbol-library.service';
import type { KidTileKind } from './kid-home-config';

/**
 * Displays a tile's picture: the item's symbol when available, or a large high-contrast SVG
 * emblem for timer tiles and empty boards/stories/talk boards.
 */
@Component({
  selector: 'app-kid-tile-visual',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (src()) {
      <img
        crossorigin="anonymous"
        class="tile-img"
        [src]="src()"
        alt=""
        decoding="async"
        (error)="src.set('')"
      />
    } @else {
      @switch (kind()) {
        @case ('games') {
          <svg class="tile-svg" viewBox="0 0 120 120" aria-hidden="true" focusable="false">
            <rect x="13" y="13" width="94" height="94" rx="20" fill="none" stroke="currentColor" stroke-width="7" />
            <g fill="currentColor">
              <circle cx="37" cy="37" r="8" />
              <circle cx="60" cy="60" r="8" />
              <circle cx="83" cy="83" r="8" />
            </g>
          </svg>
        }
        @case ('shelter') {
          <svg
            class="tile-svg tile-svg--shelter"
            viewBox="0 0 120 120"
            fill="none"
            stroke="currentColor"
            stroke-width="6"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
            focusable="false"
          >
            <path d="M14 58 60 18l46 40" />
            <path d="M26 50v50h68V50" />
            <circle cx="60" cy="58" r="8" fill="currentColor" stroke="none" />
            <path d="M44 88v-4a16 16 0 0 1 32 0v4Z" fill="currentColor" stroke="none" />
          </svg>
        }
        @case ('timer') {
          <svg
            class="tile-svg tile-svg--timer"
            viewBox="0 0 120 120"
            aria-hidden="true"
            focusable="false"
          >
            <circle class="timer-track" cx="60" cy="60" r="50" />
            <path class="timer-wedge" d="M 60 60 L 60 16 A 44 44 0 1 1 16 60 Z" />
            <circle class="timer-hub" cx="60" cy="60" r="5" />
          </svg>
        }
        @case ('talk') {
          <svg
            class="tile-svg tile-svg--talk"
            viewBox="0 0 120 120"
            fill="none"
            stroke="currentColor"
            stroke-width="6"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
            focusable="false"
          >
            <path d="M98 56a38 34 0 0 1-55 30L20 94l6-22A38 34 0 1 1 98 56Z" />
            <rect x="40" y="40" width="16" height="14" rx="3" fill="currentColor" stroke="none" />
            <rect x="64" y="40" width="16" height="14" rx="3" fill="currentColor" stroke="none" />
            <rect x="40" y="60" width="16" height="14" rx="3" fill="currentColor" stroke="none" />
            <rect x="64" y="60" width="16" height="14" rx="3" fill="currentColor" stroke="none" />
          </svg>
        }
        @case ('story') {
          <svg
            class="tile-svg tile-svg--story"
            viewBox="0 0 120 120"
            fill="none"
            stroke="currentColor"
            stroke-width="6"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
            focusable="false"
          >
            <path d="M16 28h30a14 14 0 0 1 14 14v54a10 10 0 0 0-10-10H16Z" />
            <path d="M104 28H74a14 14 0 0 0-14 14v54a10 10 0 0 1 10-10h34Z" />
          </svg>
        }
        @case ('scale') {
          <svg
            class="tile-svg tile-svg--scale"
            viewBox="0 0 120 120"
            fill="none"
            stroke="currentColor"
            stroke-width="5"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
            focusable="false"
          >
            <rect x="18" y="76" width="20" height="26" rx="5" class="scale-bar-1" />
            <rect x="50" y="50" width="20" height="52" rx="5" class="scale-bar-2" />
            <rect x="82" y="20" width="20" height="82" rx="5" class="scale-bar-3" />
          </svg>
        }
        @default {
          <svg
            class="tile-svg tile-svg--board"
            viewBox="0 0 120 120"
            fill="none"
            stroke="currentColor"
            stroke-width="6"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
            focusable="false"
          >
            <rect x="14" y="22" width="40" height="76" rx="10" class="board-step-1" />
            <rect x="66" y="22" width="40" height="76" rx="10" class="board-step-2" />
          </svg>
        }
      }
    }
  `,
  styles: `
    :host {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 100%;
      height: 100%;
      min-width: 0;
      min-height: 0;
      border-radius: var(--radius-lg, 16px);
      background: var(--color-pictogram-bg, #ffffff);
      overflow: hidden;
      padding: 6%;
    }

    .tile-img,
    .tile-svg {
      display: block;
      width: 100%;
      height: 100%;
      max-width: 100%;
      max-height: 100%;
      object-fit: contain;
    }

    .tile-svg {
      color: var(--color-primary, #1b6b63);
    }

    .timer-track {
      fill: var(--color-surface-raised, #eef1ed);
      stroke: var(--color-border-strong, #756d60);
      stroke-width: 5;
    }

    .timer-wedge {
      fill: var(--color-step-1, #c43d2d);
    }

    .timer-hub {
      fill: var(--color-text, #1c242b);
    }

    .board-step-1 {
      stroke: var(--color-step-1, #c43d2d);
      fill: var(--color-step-1-bg, #fdece8);
    }

    .board-step-2 {
      stroke: var(--color-step-2, #1e7a48);
      fill: var(--color-step-2-bg, #e6f5ec);
    }

    .scale-bar-1 {
      stroke: var(--color-step-2, #246b42);
      fill: var(--color-step-2-bg, #e7f5ec);
    }

    .scale-bar-2 {
      stroke: var(--color-step-4, #8c5a0b);
      fill: var(--color-step-4-bg, #fcf3de);
    }

    .scale-bar-3 {
      stroke: var(--color-step-1, #b8332a);
      fill: var(--color-step-1-bg, #fdeceb);
    }

    :host-context([data-theme='contrast']) {
      background: #ffffff;

      .tile-svg {
        color: #000000;
      }

      .timer-track {
        fill: #ffffff;
        stroke: #000000;
        stroke-width: 6;
      }

      .timer-wedge {
        fill: #000000;
      }

      .timer-hub {
        fill: #ffea00;
      }

      .board-step-1,
      .board-step-2,
      .scale-bar-1,
      .scale-bar-2,
      .scale-bar-3 {
        stroke: #000000;
        fill: #ffea00;
      }
    }
  `,
})
export class KidTileVisual {
  private readonly library = inject(SymbolLibraryService);

  readonly kind = input.required<KidTileKind>();
  readonly symbolId = input<string | null>(null);

  protected readonly src = signal('');

  constructor() {
    effect((cleanup) => {
      const id = this.symbolId();
      this.src.set('');
      if (!id) return;
      let cancelled = false;
      let acquired = false;
      cleanup(() => {
        cancelled = true;
        if (acquired) this.library.releaseObjectUrl(id);
      });
      this.library
        .get(id)
        .then((record) => {
          if (!record || cancelled) return;
          this.src.set(this.library.acquireObjectUrl(record));
          acquired = !!record.imageBlob;
        })
        .catch(() => {
          // Fall back to the SVG emblem if IndexedDB fails.
        });
    });
  }
}
