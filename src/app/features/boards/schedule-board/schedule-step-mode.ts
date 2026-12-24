import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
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
import { RepeatedTap } from '../../../core/repeated-tap';
import { KidReturn } from '../../kid-home/kid-return';
import { KidSession } from '../../kid-home/kid-session';
import { reducedMotionSignal } from '../board-motion';
import { insteadText } from '../../../core/plan-change';
import { PlanChangeNote } from './plan-change-note';
import { SymbolCard } from '../symbol-card/symbol-card';
import { VoiceIcon } from '../voice-icon';
import { nextPosition, resolvePosition, stepKeyAction, stepProgressLabel } from '../schedule-step';
import { ScheduleStep } from './schedule-now-next';

/**
 * Show view of a schedule that presents one step at a time: a large card, «Назад» and
 * «Готово, далі», and a «Крок 3 з 7» progress line with dots. «Готово, далі» marks the step done
 * through the board's own done state (the same as ticking it off in the full schedule).
 */
@Component({
  selector: 'app-schedule-step-mode',
  imports: [KidReturn, PlanChangeNote, SymbolCard, VoiceIcon],
  styleUrl: './schedule-step-mode.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[class.is-reduced-motion]': 'reducedMotion()',
    '(document:keydown)': 'onKeydown($event)',
  },
  template: `
    <!-- The editor tells the teacher about an empty schedule; the child's screen stays empty. -->
    @if (finished()) {
      <!-- While the shared celebration overlay is up it is the finish screen. -->
      @if (!showCelebration()) {
        <div class="step-empty step-finish">
          <p class="step-empty-title" role="status">Усі кроки виконано</p>
          <div class="step-actions step-actions--finish">
            <!-- Two choices are enough for a child. -->
            <app-kid-return />
            @if (!kid()) {
              <button type="button" class="step-btn step-btn--back" (click)="back()">Назад</button>
            }
            <button
              #againBtn
              type="button"
              class="step-btn"
              [class.step-btn--next]="!kid()"
              [class.step-btn--back]="kid()"
              (click)="onAgain($event)"
            >
              Ще раз
            </button>
          </div>
        </div>
      }
    } @else if (filledSteps().length) {
      <div class="step-progress">
        <p class="step-progress-label" role="status" aria-atomic="true">
          {{ progressLabel() }}<span class="step-progress-text">{{ currentSuffix() }}</span>
        </p>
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

      @if (off().length) {
        <app-plan-change-note [cancelled]="off()" />
      }
      @if (replaced(); as old) {
        <app-plan-change-note [cancelled]="[old]" [next]="shown()[0].label" />
      }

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
            @if (step.item.recordingId) {
              <!-- Covers the card: a tap anywhere on it plays the teacher's voice. -->
              <button
                type="button"
                class="step-hear"
                [attr.aria-label]="'Прослухати: ' + step.label"
                (click)="hear.emit(step.index)"
              >
                <app-voice-icon />
              </button>
            }
          </div>
        }
      </div>

      <div class="step-actions">
        <button
          #backBtn
          type="button"
          class="step-btn step-btn--back"
          [disabled]="position() === 0"
          (click)="back()"
        >
          Назад
        </button>
        <button #nextBtn type="button" class="step-btn step-btn--next" (click)="onNext($event)">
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
  /** Every step with a picture, the cancelled ones too. */
  readonly steps = input<readonly ScheduleStep[]>([]);
  /** The steps to do, in schedule order. */
  readonly filledSteps = input.required<readonly ScheduleStep[]>();
  /** While the shared celebration overlay is up it owns the keyboard. */
  readonly showCelebration = input<boolean>(false);

  /** The step's done state is toggled by the host, which also plays the chime. */
  readonly toggleDone = output<number>();
  readonly resetAll = output<void>();
  /** Play the teacher's recording of this step; null when the view moves to another one. */
  readonly hear = output<number | null>();

  protected readonly kid = inject(KidSession).active;
  /** One for both: the next step, or «Ще раз», appears under the finger that pressed the button. */
  private readonly taps = new RepeatedTap();
  protected readonly reducedMotion = reducedMotionSignal();
  private readonly backBtn = viewChild<ElementRef<HTMLButtonElement>>('backBtn');
  private readonly nextBtn = viewChild<ElementRef<HTMLButtonElement>>('nextBtn');
  private readonly againBtn = viewChild<ElementRef<HTMLButtonElement>>('againBtn');

  /**
   * Where the teacher moved to; null follows the board's done state (start or resume). An edit in
   * another tab may move the step, so it is found by its key; the finish screen has none.
   */
  private readonly chosen = signal<{ position: number; key?: number } | null>(null);
  private previousDone = 0;
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();

  private readonly doneCount = computed(
    () => this.filledSteps().filter((step) => step.item.done).length,
  );

  /** 0-based index among the filled steps; `total` is the finish screen. */
  protected readonly position = computed(() => {
    const steps = this.filledSteps();
    const chosen = this.chosen();
    const at = chosen ? steps.findIndex(({ key }) => key === chosen.key) : -1;
    return resolvePosition(
      at >= 0 ? at : (chosen?.position ?? null),
      steps.map((step) => !!step.item.done),
    );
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
  /** What the screen reader hears after «Крок 2 з 7»: «: намилити руки», the step's own text. */
  protected readonly currentSuffix = computed(() => {
    const step = this.shown()[0];
    const text = step?.label.trim() || step?.item.heading?.trim();
    if (!text) return '';
    return `: ${step.instead ? insteadText(step.instead, text) : text}`;
  });

  /** The cancelled step this one stands in for. */
  protected readonly replaced = computed(() => {
    const [step] = this.shown();
    return step?.instead ? this.steps().find(({ index }) => index === step.index - 1) : undefined;
  });
  /**
   * The other cancelled steps between the step before and this one, so that none leaves the plan
   * unseen. After the last step there is no other place to tell of them.
   */
  protected readonly off = computed(() => {
    const todo = this.filledSteps();
    const at = this.position();
    const from = todo[at - 1]?.index ?? -1;
    const to = todo[at + 1] ? todo[at].index : Infinity;
    return this.steps().filter(
      (step) =>
        step.status === 'cancelled' &&
        step.index > from &&
        step.index < to &&
        step !== this.replaced(),
    );
  });

  constructor() {
    // «Ще раз», the corner reset and edits from another tab all lower the done count: start over
    // from the first open step rather than staying where the teacher was.
    effect(() => {
      const done = this.doneCount();
      if (done < this.previousDone) {
        this.chosen.set(null);
        // The corner reset button disappears with the progress it clears; keep the keyboard here.
        this.focusNextIfLost();
      }
      this.previousDone = done;
    });
    // Keyboard focus follows the active button: the finish screen swaps the buttons.
    effect(() => this.againBtn()?.nativeElement.focus());
    // Take focus from the dialog's exit button, or from the adult's view list the step view was
    // just chosen in, so Space/Enter/arrows go on instead of pressing or reopening those.
    effect(() => {
      if (this.nextBtn()) this.focusNextIfLost();
    });
    inject(DestroyRef).onDestroy(() => this.timers.forEach(clearTimeout));
  }

  /** Moves focus to «Готово, далі» unless the teacher is deliberately somewhere else. */
  private focusNextIfLost(): void {
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      const button = this.nextBtn();
      if (!button) return;
      const active = this.document.activeElement;
      if (
        !active ||
        active === this.document.body ||
        active instanceof HTMLDialogElement ||
        active.classList.contains('show-btn--exit') ||
        active.closest('app-schedule-view-switch')
      ) {
        button.nativeElement.focus({ preventScroll: true });
      }
    });
    this.timers.add(timer);
  }

  /** The voice of the step ends with it, and its listen button must not take the focus along. */
  private leaveStep(): void {
    this.hear.emit(null);
    if (this.document.activeElement?.classList.contains('step-hear')) {
      this.nextBtn()?.nativeElement.focus({ preventScroll: true });
    }
  }

  protected onNext(event: Event): void {
    if (!this.taps.isRepeat(event)) this.next();
  }

  protected onAgain(event: Event): void {
    if (!this.taps.isRepeat(event)) this.again();
  }

  protected next(): void {
    const steps = this.filledSteps();
    const position = this.position();
    const step = steps[position];
    if (!step) return;
    if (!step.item.done) this.toggleDone.emit(step.index);
    const done = steps.map((entry) => !!entry.item.done);
    done[position] = true;
    this.leaveStep();
    this.choose(nextPosition(done, position));
  }

  private choose(position: number): void {
    this.chosen.set({ position, key: this.filledSteps()[position]?.key });
  }

  protected back(): void {
    const target = Math.max(0, this.position() - 1);
    this.leaveStep();
    this.choose(target);
    // «Назад» is disabled on the first step; do not leave the keyboard on a dead button.
    const back = this.backBtn()?.nativeElement;
    if (target === 0 && back && this.document.activeElement === back) {
      this.nextBtn()?.nativeElement.focus({ preventScroll: true });
    }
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
