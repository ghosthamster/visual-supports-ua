import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  DOCUMENT,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { isAssistiveClick } from '../../core/assistive-click';
import { ignoreHoldRelease } from '../../core/hold-release';
import { reducedMotionSignal } from '../boards/board-motion';
import { SHOW_EXIT_ASSISTIVE_MS } from '../boards/show-board/show-board';

/** Longer than any tap of a child, and still quick with one hand. */
export const HOLD_MS = 700;
/** After it has worked, one press too many starts nothing. */
const QUIET_MS = 1000;

/**
 * A control of the adult on a screen a child looks at and touches. A finger or a mouse has to hold
 * it: taps, also many quick ones, do nothing. The keyboard, a switch and a screen reader cannot
 * hold, so they press twice, as on the exit of show mode.
 *
 * When there is nothing to do it stays in its place and keeps the focus (`aria-disabled`).
 */
@Component({
  selector: 'app-hold-button',
  template: `
    <button
      type="button"
      class="tbtn"
      [class.is-holding]="holding()"
      [class.is-still]="reducedMotion()"
      [attr.aria-disabled]="disabled() || null"
      (contextmenu)="$event.preventDefault()"
      (pointerdown)="press($event)"
      (pointerup)="release()"
      (pointerleave)="release()"
      (pointercancel)="release()"
      (click)="click($event)"
    >
      <span class="fill" aria-hidden="true"></span>
      <span class="words">
        <span>
          {{ label() }} <span class="sr-only">{{ what() }},</span>
        </span>
        <!-- Both hints share one place, so the button never changes its size. -->
        <small>
          <span [class.is-off]="armed()">
            утримуйте <span class="sr-only">або натисніть двічі</span>
          </span>
          <span [class.is-off]="!armed()">ще раз</span>
        </small>
      </span>
    </button>
    <span class="sr-only" role="status">{{ armed() ? 'Натисніть ще раз.' : '' }}</span>
  `,
  styleUrl: './hold-button.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HoldButton {
  readonly label = input.required<string>();
  /** The rest of the name, for a screen reader. */
  readonly what = input.required<string>();
  readonly disabled = input(false);
  readonly held = output<void>();

  private readonly window = inject(DOCUMENT).defaultView;
  protected readonly reducedMotion = reducedMotionSignal();
  protected readonly holding = signal(false);
  /** The first press of a user who cannot hold was made. */
  protected readonly armed = signal(false);
  private holdTimer?: ReturnType<typeof setTimeout>;
  private armTimer?: ReturnType<typeof setTimeout>;
  private quietUntil = 0;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.release();
      this.disarm();
    });
  }

  protected press(event: PointerEvent): void {
    if (this.disabled() || (event.pointerType === 'mouse' && event.button !== 0)) return;
    this.release();
    this.holding.set(true);
    this.holdTimer = setTimeout(() => {
      ignoreHoldRelease(this.window);
      this.done();
    }, HOLD_MS);
  }

  protected release(): void {
    clearTimeout(this.holdTimer);
    this.holding.set(false);
  }

  protected click(event: Event): void {
    if (this.disabled() || !isAssistiveClick(event) || performance.now() < this.quietUntil) return;
    if (this.armed()) {
      this.done();
      return;
    }
    this.armed.set(true);
    this.armTimer = setTimeout(() => this.armed.set(false), SHOW_EXIT_ASSISTIVE_MS);
  }

  private done(): void {
    this.release();
    this.disarm();
    this.quietUntil = performance.now() + QUIET_MS;
    if (!this.disabled()) this.held.emit();
  }

  private disarm(): void {
    clearTimeout(this.armTimer);
    this.armed.set(false);
  }
}
