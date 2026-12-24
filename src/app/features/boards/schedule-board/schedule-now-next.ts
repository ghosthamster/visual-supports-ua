import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { BoardItem, BoardStyle, SymbolSize } from '../../../core/models';
import { KidReturn } from '../../kid-home/kid-return';
import { ScheduleStepStatus } from '../schedule-show';
import { SymbolCard } from '../symbol-card/symbol-card';
import { VoiceIcon } from '../voice-icon';

export interface ScheduleStep {
  index: number;
  /** Stays with the step when an edit in another tab moves it (show mode). */
  key: number;
  /** 1-based position among filled steps, or null when the slot is empty. */
  filledNumber: number | null;
  item: BoardItem;
  imageUrl: string | null;
  label: string;
  isEmpty: boolean;
  status: ScheduleStepStatus;
}

@Component({
  selector: 'app-schedule-now-next',
  imports: [KidReturn, SymbolCard, VoiceIcon],
  styleUrl: './schedule-now-next.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <!-- The editor tells the teacher about an empty schedule; the child's screen stays empty. -->
    @if (filledSteps().length) {
      <div class="now-next-stage">
        @if (allDone() && !showCelebration()) {
          <div class="now-next-empty" role="status">
            <p class="now-next-empty-title">Усі кроки виконано</p>
            <div class="board-finished-bar">
              <app-kid-return />
              <button type="button" class="board-finished-btn" (click)="resetAll.emit()">
                Ще раз
              </button>
            </div>
          </div>
        } @else {
          @if (currentStep(); as nowStep) {
            <div
              class="now-next-slot now-next-slot--now"
              [class.has-voice]="nowStep.item.recordingId"
            >
              <div class="now-next-head">
                <span class="now-next-pill now-next-pill--now">Зараз</span>
                @if (nowStep.item.recordingId) {
                  <!-- A tap on the card itself moves on to the next step. -->
                  <button
                    type="button"
                    class="now-next-hear"
                    [attr.aria-label]="'Прослухати: ' + nowStep.label"
                    (click)="hear.emit(nowStep.index)"
                  >
                    <app-voice-icon />
                  </button>
                }
              </div>
              <app-symbol-card
                [imageUrl]="nowStep.imageUrl"
                [label]="nowStep.label"
                [labelPosition]="style().labelPosition"
                [letterCase]="style().letterCase"
                [size]="cardSize()"
                [heading]="nowStep.item.heading ?? ''"
                [stepColor]="nowStep.item.color || '#1b6b63'"
                [done]="nowStep.item.done"
                [highlighted]="true"
                [empty]="nowStep.isEmpty"
                [highContrast]="style().highContrast"
                mode="show"
                [fontFamily]="style().fontFamily"
                (activate)="toggleDone.emit(nowStep.index)"
              />
            </div>
          }

          @if (nextStep(); as upcomingStep) {
            <div class="now-next-arrow" aria-hidden="true">
              <svg viewBox="0 0 48 48" focusable="false">
                <path d="M6 24 H38 M27 12 L40 24 L27 36" />
              </svg>
            </div>

            <div class="now-next-slot now-next-slot--next">
              <span class="now-next-pill now-next-pill--next">Далі</span>
              <app-symbol-card
                [imageUrl]="upcomingStep.imageUrl"
                [label]="upcomingStep.label"
                [labelPosition]="style().labelPosition"
                [letterCase]="style().letterCase"
                [size]="cardSize()"
                [heading]="upcomingStep.item.heading ?? ''"
                [stepColor]="upcomingStep.item.color ?? ''"
                [done]="upcomingStep.item.done"
                [empty]="upcomingStep.isEmpty"
                [highContrast]="style().highContrast"
                mode="show"
                [fontFamily]="style().fontFamily"
                (activate)="toggleDone.emit(upcomingStep.index)"
              />
            </div>
          }
        }
      </div>

      <ol class="now-next-strip" aria-label="Прогрес розкладу">
        @for (step of filledSteps(); track step.index) {
          <li
            class="strip-dot"
            [class.is-done]="step.status === 'done'"
            [class.is-current]="step.status === 'current'"
            [class.is-next]="step.status === 'next'"
            [attr.title]="step.label"
          >
            <span class="strip-dot-marker" aria-hidden="true">
              @if (step.status === 'done') {
                ✓
              } @else {
                {{ step.filledNumber }}
              }
            </span>
            <span class="strip-dot-label">{{ step.label }}</span>
          </li>
        }
      </ol>
    }
  `,
})
export class ScheduleNowNext {
  readonly style = input.required<BoardStyle>();
  readonly cardSize = input.required<SymbolSize>();
  readonly filledSteps = input.required<readonly ScheduleStep[]>();
  readonly currentStep = input<ScheduleStep | null>(null);
  readonly nextStep = input<ScheduleStep | null>(null);
  readonly allDone = input<boolean>(false);
  readonly showCelebration = input<boolean>(false);

  readonly toggleDone = output<number>();
  readonly resetAll = output<void>();
  readonly hear = output<number>();
}
