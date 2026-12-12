import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { SCHEDULE_SHOW_MODES, ScheduleShowMode } from '../../../core/models';

export const SCHEDULE_VIEW_LABELS: Readonly<Record<ScheduleShowMode, string>> = {
  all: 'Усі кроки',
  nowNext: 'Зараз і далі',
  step: 'По одному кроку',
};

/**
 * Lets the adult change how a schedule is shown without leaving show mode. It is a round button
 * in the show toolbar (project it with `showToolbar`) that opens the three choices, so it takes
 * no room from the schedule itself.
 */
@Component({
  selector: 'app-schedule-view-switch',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:pointerdown)': 'onOutside($event)',
    '(keydown.escape)': 'onEscape($event)',
  },
  styles: `
    :host {
      position: relative;
      display: inline-flex;
    }
    .trigger {
      appearance: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 44px;
      height: 44px;
      padding: 0;
      border-radius: var(--radius-pill, 9999px);
      border: 1.5px solid var(--color-border-strong, #756d60);
      background: var(--color-surface, #ffffff);
      color: var(--color-text-muted, #4e5964);
      cursor: pointer;
      touch-action: manipulation;
    }
    .trigger:hover,
    .trigger[aria-expanded='true'] {
      color: var(--color-primary, #1b6b63);
      border-color: var(--color-primary, #1b6b63);
    }
    .panel {
      position: absolute;
      inset-block-start: calc(100% + 0.4rem);
      inset-inline-end: 0;
      z-index: 40;
      display: grid;
      gap: 0.35rem;
      padding: 0.5rem;
      border-radius: var(--radius-lg, 16px);
      border: 2px solid var(--color-border-strong, #756d60);
      background: var(--color-surface, #ffffff);
      color: var(--color-text, #1c242b);
      box-shadow: var(--shadow-md, 0 4px 12px rgb(0 0 0 / 18%));
    }
    .option {
      appearance: none;
      min-height: 48px;
      padding: 0.2rem 1rem;
      border-radius: var(--radius-pill, 999px);
      border: 2px solid var(--color-border-strong, #756d60);
      background: var(--color-surface, #ffffff);
      color: var(--color-text, #1c242b);
      font: inherit;
      font-size: 1.05rem;
      font-weight: var(--weight-bold, 700);
      text-align: start;
      white-space: nowrap;
      cursor: pointer;
    }
    .option[aria-pressed='true'] {
      background: var(--color-primary, #1b6b63);
      border-color: var(--color-primary, #1b6b63);
      color: var(--color-on-primary, #ffffff);
    }
    button:focus-visible {
      outline: var(--focus-ring-width, 3px) solid var(--color-focus-ring, #125fc3);
      outline-offset: 2px;
    }
    :host-context([data-theme='contrast']) {
      .trigger,
      .panel,
      .option {
        background: #000000;
        color: #ffea00;
        border-color: #ffea00;
      }
      .option[aria-pressed='true'] {
        background: #ffea00;
        color: #000000;
      }
    }
  `,
  template: `
    <button
      #trigger
      type="button"
      class="trigger"
      aria-controls="schedule-view-panel"
      [attr.aria-expanded]="open()"
      [attr.aria-label]="'Вигляд розкладу: ' + labels[current()]"
      title="Вигляд розкладу"
      (click)="open.set(!open())"
    >
      <svg
        viewBox="0 0 24 24"
        width="20"
        height="20"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
        focusable="false"
      >
        <rect x="3" y="4" width="18" height="16" rx="2" />
        <path d="M3 9h18M9 9v11" />
      </svg>
    </button>
    @if (open()) {
      <div id="schedule-view-panel" class="panel" role="group" aria-label="Вигляд розкладу">
        @for (mode of modes; track mode) {
          <button
            type="button"
            class="option"
            [attr.aria-pressed]="current() === mode"
            (click)="choose(mode)"
          >
            {{ labels[mode] }}
          </button>
        }
      </div>
    }
  `,
})
export class ScheduleViewSwitch {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly trigger = viewChild<ElementRef<HTMLButtonElement>>('trigger');

  protected readonly modes = SCHEDULE_SHOW_MODES;
  protected readonly labels = SCHEDULE_VIEW_LABELS;
  protected readonly open = signal(false);

  readonly current = input.required<ScheduleShowMode>();
  readonly modeChange = output<ScheduleShowMode>();

  protected choose(mode: ScheduleShowMode): void {
    this.open.set(false);
    this.trigger()?.nativeElement.focus();
    if (mode !== this.current()) this.modeChange.emit(mode);
  }

  protected onOutside(event: Event): void {
    if (
      this.open() &&
      event.target instanceof Node &&
      !this.host.nativeElement.contains(event.target)
    ) {
      this.open.set(false);
    }
  }

  protected onEscape(event: Event): void {
    if (!this.open()) return;
    // Close the list, not the whole show mode.
    event.preventDefault();
    event.stopPropagation();
    this.open.set(false);
    this.trigger()?.nativeElement.focus();
  }
}
