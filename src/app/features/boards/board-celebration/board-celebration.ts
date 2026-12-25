import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  effect,
  ElementRef,
  inject,
  input,
  output,
  Signal,
  signal,
  viewChild,
} from '@angular/core';
import { RepeatedTap } from '../../../core/repeated-tap';
import { KidReturn } from '../../kid-home/kid-return';
import { KidSession } from '../../kid-home/kid-session';
import { reducedMotionSignal } from '../board-motion';
import { BoardMode } from '../board-ui.types';

/**
 * Tracks completion celebration visibility so it only fires on a `false -> true` transition
 * during an active show session — never when opening an already-complete board or switching boards/modes.
 * With `doneCount` it also needs a step just done: a plan that is complete because the adult cancelled
 * or removed its last open step is no success of the child.
 * Must be called in an Angular injection context.
 */
export function useCelebrationState(
  boardId: Signal<string>,
  mode: Signal<BoardMode>,
  isComplete: Signal<boolean>,
  doneCount?: Signal<number>,
): Signal<boolean> {
  const celebrating = signal(false);
  let prevBoardId: string | null = null;
  let prevMode: BoardMode | null = null;
  let prevComplete = false;
  let prevDone = 0;

  effect(() => {
    const currentId = boardId();
    const currentMode = mode();
    const currentComplete = isComplete();
    const currentDone = doneCount?.() ?? 0;
    const justDone = !doneCount || currentDone > prevDone;
    prevDone = currentDone;

    if (currentId !== prevBoardId || currentMode !== prevMode) {
      prevBoardId = currentId;
      prevMode = currentMode;
      prevComplete = currentComplete;
      celebrating.set(false);
      return;
    }

    if (currentMode === 'show' && !prevComplete && currentComplete && justDone) {
      celebrating.set(true);
    } else if (!currentComplete) {
      celebrating.set(false);
    }

    prevComplete = currentComplete;
  });

  return celebrating.asReadonly();
}

/**
 * Calm, sensory-friendly celebration overlay shared by First-Then, Schedule, and Token boards.
 */
@Component({
  selector: 'app-board-celebration',
  imports: [KidReturn],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[class.is-reduced-motion]': 'reducedMotion()',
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
      background: var(--color-surface, #ffffff);
      color: var(--color-text, #1c242b);
      text-align: center;
      overflow: hidden;
      animation: celebrationFadeIn 320ms var(--ease-out, ease-out) both;

      @supports (color: color-mix(in srgb, red, blue)) {
        background: color-mix(in srgb, var(--color-surface, #ffffff) 94%, var(--color-success, #236b3b));
      }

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

    .celebration-actions {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: center;
      gap: clamp(0.75rem, 2vh, 1.5rem);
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

      /* In a child session the way back to the tiles is the main button. */
      &.is-second {
        background: var(--color-surface, #ffffff);
        color: var(--color-primary, #1b6b63);
        box-shadow: none;
      }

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
      [class.is-reduced-motion]="reducedMotion()"
      role="region"
      [attr.aria-label]="heading()"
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
      <h2 #title class="celebration-heading" tabindex="-1">{{ heading() }}</h2>
      <ng-content />
      <div class="celebration-actions">
        <app-kid-return />
        <button
          #resetBtn
          type="button"
          class="celebration-reset-btn"
          [class.is-second]="kid()"
          (click)="reset($event)"
        >
          {{ resetLabel() }}
        </button>
      </div>
    </div>
  `,
})
export class BoardCelebration implements AfterViewInit {
  private readonly titleRef = viewChild<ElementRef<HTMLElement>>('title');
  private readonly resetBtnRef = viewChild<ElementRef<HTMLButtonElement>>('resetBtn');

  readonly heading = input<string>('Усе зроблено! Молодець!');
  readonly resetLabel = input<string>('Ще раз');

  readonly resetBoard = output<void>();

  protected readonly kid = inject(KidSession).active;
  private readonly taps = new RepeatedTap();

  protected readonly reducedMotion = reducedMotionSignal();

  protected reset(event: Event): void {
    if (!this.taps.isRepeat(event)) this.resetBoard.emit();
  }

  ngAfterViewInit(): void {
    // «Ще раз» may appear right under the tap on the last card.
    this.taps.start();
    // The focus goes to the words, which a screen reader reads, and not to a button: the child may
    // press once more, and that must not take the reward away.
    this.resetBtnRef()?.nativeElement.scrollIntoView?.({ block: 'nearest', behavior: 'instant' });
    this.titleRef()?.nativeElement.focus({ preventScroll: true });
  }
}
