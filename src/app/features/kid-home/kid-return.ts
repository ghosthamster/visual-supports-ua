import { ChangeDetectionStrategy, Component, DOCUMENT, inject } from '@angular/core';
import { Router } from '@angular/router';
import { RepeatedTap, swallowTapBurst } from '../../core/repeated-tap';
import { kidReturnQuery, KidSession } from './kid-session';

/**
 * «До вибору»: the child's own way back to the tiles where something has ended (a story, a finished
 * board, a timer, a game). The session goes on, so no adult is asked. Outside a child session it
 * shows nothing.
 */
@Component({
  selector: 'app-kid-return',
  changeDetection: ChangeDetectionStrategy.OnPush,
  // «Ще раз» after it becomes the second button (`_boards-shared.scss`).
  host: { '[class.is-active]': 'active()' },
  template: `
    @if (active()) {
      <button type="button" class="kid-return" (click)="leave($event)">
        <!-- The child screen in small: four tiles. -->
        <svg viewBox="0 0 48 48" aria-hidden="true" focusable="false">
          <rect x="4" y="4" width="18" height="18" rx="5" />
          <rect x="26" y="4" width="18" height="18" rx="5" />
          <rect x="4" y="26" width="18" height="18" rx="5" />
          <rect x="26" y="26" width="18" height="18" rx="5" />
        </svg>
        <span>До вибору</span>
      </button>
    }
  `,
  styles: `
    :host {
      display: contents;
    }

    .kid-return {
      appearance: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: var(--kid-return-gap, 0.75rem);
      min-height: var(--kid-return-height, clamp(3.5rem, 9vh, 5.5rem));
      max-width: 100%;
      padding: var(--kid-return-ends, 0.25rem)
        var(--kid-return-padding, clamp(1.25rem, 3vw, 2.5rem));
      border: var(--border-width-card, 2px) solid var(--color-primary);
      border-radius: var(--radius-pill, 9999px);
      background: var(--color-primary);
      color: var(--color-on-primary);
      font: inherit;
      font-size: var(--kid-return-font, clamp(1.25rem, 3.2vh, 2rem));
      font-weight: var(--weight-extrabold, 800);
      line-height: 1.15;
      cursor: pointer;
      touch-action: manipulation;
      -webkit-touch-callout: none;
      user-select: none;

      &:focus-visible {
        outline: var(--focus-ring-width) solid var(--color-focus-ring);
        outline-offset: 3px;
      }
    }

    svg {
      flex-shrink: 0;
      width: var(--kid-return-picture, clamp(2rem, 5.5vh, 3.25rem));
      height: var(--kid-return-picture, clamp(2rem, 5.5vh, 3.25rem));
      fill: currentColor;
    }
  `,
})
export class KidReturn {
  private readonly router = inject(Router);
  private readonly document = inject(DOCUMENT);
  protected readonly active = inject(KidSession).active;
  private readonly taps = new RepeatedTap();

  constructor() {
    // The button may appear right under the tap that ended the story or the board.
    this.taps.start();
  }

  protected leave(event: Event): void {
    if (this.taps.isRepeat(event)) return;
    // The second tap of a double tap must not open a tile.
    swallowTapBurst(this.document);
    void this.router.navigate(['/kid'], {
      queryParams: kidReturnQuery(this.router.routerState.snapshot.root.queryParamMap),
      replaceUrl: true,
    });
  }
}
