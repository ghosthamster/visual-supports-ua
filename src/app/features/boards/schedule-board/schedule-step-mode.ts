import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DOCUMENT,
  effect,
  ElementRef,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { BoardStyle, SymbolSize } from '../../../core/models';
import { reducedMotionSignal } from '../board-motion';
import { SymbolCard } from '../symbol-card/symbol-card';
import { clampPosition, startPosition, stepKeyAction, stepProgressLabel } from '../schedule-step';
import { ScheduleStep } from './schedule-now-next';

/**
 * Show view of a schedule that presents one step at a time: a large card, «Назад» and
 * «Готово, далі», and a «Крок 3 з 7» progress line with dots. «Готово, далі» marks the step done
 * through the board's own done state (the same as ticking it off in the full schedule).
 */
@Component({
  selector: 'app-schedule-step-mode',
  imports: [SymbolCard],
  styleUrl: './schedule-step-mode.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[class.is-reduced-motion]': 'reducedMotion()',
    '(document:keydown)': 'onKeydown($event)',
  },
  template: `
    @if (filledSteps().length === 0) {
      <div class="step-empty" role="status">
        <p class="step-empty-title">У розкладі ще немає кроків</p>
        <p class="step-empty-hint">Додайте символи в редакторі, щоб показувати їх по одному.</p>
      </div>
    } @else if (finished()) {
      <!-- While the shared celebration overlay is up it is the finish screen. -->
      @if (!showCelebration()) {
        <div class="step-empty step-finish" role="status">
          <p class="step-empty-title">Усі кроки виконано</p>
          <div class="step-actions step-actions--finish">
            <button type="button" class="step-btn step-btn--back" (click)="back()">Назад</button>
            <button #againBtn type="button" class="step-btn step-btn--next" (click)="again()">
              Ще раз
            </button>
          </div>
        </div>
      }
    } @else {
      <div class="step-progress">
        <p class="step-progress-label" aria-live="polite">{{ progressLabel() }}</p>
        <ol class="step-dots" aria-hidden="true">
          @for (step of filledSteps(); track step.index; let i = $index) {
            <li
              class="step-dot"
              [class.is-current]="i === position()"
              [class.is-done]="step.item.done"
            ></li>
          }
        </ol>
      </div>

      <div class="step-stage">
        @for (step of shown(); track step.index) {
          <div class="step-slot">
            <app-symbol-card
              [imageUrl]="step.imageUrl"
              [label]="step.label"
              [labelPosition]="style().labelPosition"
              [letterCase]="style().letterCase"
              [size]="cardSize()"
              [heading]="step.item.heading ?? ''"
              [stepColor]="step.item.color || '#1b6b63'"
              [done]="step.item.done"
              [highlighted]="true"
              [interactive]="false"
              [highContrast]="style().highContrast"
              mode="show"
              [fontFamily]="style().fontFamily"
            />
          </div>
        }
      </div>

      <div class="step-actions">
        <button
          type="button"
          class="step-btn step-btn--back"
          [disabled]="position() === 0"
          (click)="back()"
        >
          Назад
        </button>
        <button #nextBtn type="button" class="step-btn step-btn--next" (click)="next()">
          Готово, далі
        </button>
      </div>
    }
  `,
})
export class ScheduleStepMode {
  private readonly document = inject(DOCUMENT);

  readonly style = input.required<BoardStyle>();
  readonly cardSize = input.required<SymbolSize>();
  /** Filled steps only, in schedule order. */
  readonly filledSteps = input.required<readonly ScheduleStep[]>();
  readonly allDone = input<boolean>(false);
  /** While the shared celebration overlay is up it owns the keyboard. */
  readonly showCelebration = input<boolean>(false);

  /** The step's done state is toggled by the host, which also plays the chime. */
  readonly toggleDone = output<number>();
  readonly resetAll = output<void>();

  protected readonly reducedMotion = reducedMotionSignal();
  private readonly nextBtn = viewChild<ElementRef<HTMLButtonElement>>('nextBtn');
  private readonly againBtn = viewChild<ElementRef<HTMLButtonElement>>('againBtn');

  /** Where the teacher moved to; null follows the board's done state (start or resume). */
  private readonly chosen = signal<number | null>(null);
  private previousDone = 0;

  private readonly doneCount = computed(
    () => this.filledSteps().filter((step) => step.item.done).length,
  );

  /** 0-based index among the filled steps; `total` is the finish screen. */
  protected readonly position = computed(() => {
    const steps = this.filledSteps();
    const wanted = this.chosen() ?? startPosition(steps.map((step) => !!step.item.done));
    return clampPosition(wanted, steps.length, this.allDone());
  });
  protected readonly finished = computed(
    () => this.filledSteps().length > 0 && this.position() >= this.filledSteps().length,
  );
  protected readonly shown = computed(() => {
    const step = this.filledSteps()[this.position()];
    return step ? [step] : [];
  });
  protected readonly progressLabel = computed(() =>
    stepProgressLabel(this.position(), this.filledSteps().length),
  );

  constructor() {
    // «Ще раз», the corner reset and edits from another tab all lower the done count: start over
    // from the first open step rather than staying where the teacher was.
    effect(() => {
      const done = this.doneCount();
      if (done < this.previousDone) this.chosen.set(null);
      this.previousDone = done;
    });
    // Keyboard focus follows the active button: the finish screen swaps the buttons.
    effect(() => this.againBtn()?.nativeElement.focus());
    // Take focus from the dialog's exit button so Space/Enter go on instead of pressing it.
    effect((cleanup) => {
      const button = this.nextBtn();
      if (!button) return;
      const timer = setTimeout(() => {
        const active = this.document.activeElement;
        if (
          !active ||
          active === this.document.body ||
          active instanceof HTMLDialogElement ||
          active.classList.contains('show-btn--exit')
        ) {
          button.nativeElement.focus({ preventScroll: true });
        }
      });
      cleanup(() => clearTimeout(timer));
    });
  }

  protected next(): void {
    const steps = this.filledSteps();
    const position = this.position();
    const step = steps[position];
    if (!step) return;
    if (!step.item.done) this.toggleDone.emit(step.index);
    this.chosen.set(position + 1);
  }

  protected back(): void {
    this.chosen.set(Math.max(0, this.position() - 1));
  }

  protected again(): void {
    this.chosen.set(null);
    this.resetAll.emit();
  }

  protected onKeydown(event: KeyboardEvent): void {
    const action = stepKeyAction(event);
    if (!action || event.defaultPrevented || this.showCelebration()) return;
    if (this.filledSteps().length === 0) return;
    const target = event.target instanceof Element ? event.target : null;
    // Fields, and the adult's view list, keep their own keys.
    if (target?.closest('input, select, textarea, [contenteditable], app-schedule-view-switch'))
      return;
    // Space and Enter on a focused button press that button (exit, «Назад», «Ще раз»).
    const activatesFocused = event.key !== 'ArrowRight' && event.key !== 'ArrowLeft';
    if (activatesFocused && target?.closest('button, a[href]')) {
      // The browser presses it; a held key must not repeat the press and race through the steps.
      if (event.repeat) event.preventDefault();
      return;
    }
    event.preventDefault();
    if (event.repeat) return;
    if (this.finished()) {
      if (action === 'back') this.back();
      return;
    }
    if (action === 'next') this.next();
    else this.back();
  }
}
