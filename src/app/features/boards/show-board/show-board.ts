import { DOCUMENT } from '@angular/common';
import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  OnDestroy,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { reducedMotionSignal } from '../board-motion';
import { ShowSoundService } from '../show-sound.service';

export const SHOW_EXIT_HOLD_MS = 1000;
export const SHOW_EXIT_DOUBLE_TAP_MS = 450;
const EXIT_HINT_HIDE_MS = 2600;
const HOLD_PROGRESS_STEPS = 3;

type GuardedAction = 'exit' | 'reset';

@Component({
  selector: 'app-show-board',
  templateUrl: './show-board.html',
  styleUrl: './show-board.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [ShowSoundService],
  host: {
    '(document:fullscreenchange)': 'onFullscreenChange()',
    '[attr.data-theme]': 'highContrast() ? "contrast" : null',
  },
})
export class ShowBoard implements AfterViewInit, OnDestroy {
  readonly title = input<string>('');
  readonly highContrast = input<boolean>(false);
  readonly boardColor = input<string>('');
  /**
   * Close the dialog as soon as exit is requested. Hosts whose navigation can be
   * cancelled (e.g. an unsaved-changes guard) pass false; ngOnDestroy closes it.
   */
  readonly closeOnExit = input<boolean>(true);
  /** Show a long-press / double-tap guarded reset button in the corner controls. */
  readonly showReset = input<boolean>(false);

  readonly exit = output<void>();
  readonly resetBoard = output<void>();

  private readonly document = inject(DOCUMENT);
  protected readonly sound = inject(ShowSoundService);
  private readonly dialogRef = viewChild<ElementRef<HTMLDialogElement>>('dialog');
  private readonly stageRef = viewChild<ElementRef<HTMLElement>>('stage');
  private readonly exitBtnRef = viewChild<ElementRef<HTMLButtonElement>>('exitBtn');

  private openerElement: HTMLElement | null = null;
  private focusRestored = false;
  private holdTimer: ReturnType<typeof setTimeout> | null = null;
  private holdStepTimer: ReturnType<typeof setInterval> | null = null;
  private hintTimer: ReturnType<typeof setTimeout> | null = null;
  private lastTapByAction: Record<GuardedAction, number> = { exit: 0, reset: 0 };
  private completedViaHold: GuardedAction | null = null;

  protected readonly isFullscreen = signal(false);
  protected readonly fullscreenSupported = signal(
    typeof this.document.documentElement?.requestFullscreen === 'function',
  );
  protected readonly holdingAction = signal<GuardedAction | null>(null);
  protected readonly hintAction = signal<GuardedAction | null>(null);
  protected readonly holdStep = signal(0);
  protected readonly reducedMotion = reducedMotionSignal();

  protected readonly holdStepScale = computed(() =>
    Math.min(1, this.holdStep() / HOLD_PROGRESS_STEPS),
  );

  protected readonly exitHintText = computed(() => {
    if (this.reducedMotion() && this.holdingAction() === 'exit' && this.holdStep() > 0) {
      return `Утримуйте… ${this.holdStep()}/${HOLD_PROGRESS_STEPS} (або Esc / двічі Enter)`;
    }
    return 'Утримуйте, щоб вийти (або Esc / двічі Enter)';
  });

  protected readonly resetHintText = computed(() => {
    if (this.reducedMotion() && this.holdingAction() === 'reset' && this.holdStep() > 0) {
      return `Утримуйте… ${this.holdStep()}/${HOLD_PROGRESS_STEPS}`;
    }
    return 'Утримуйте або двічі натисніть, щоб скинути';
  });

  ngAfterViewInit(): void {
    const active = this.document.activeElement;
    this.openerElement = active instanceof HTMLElement ? active : null;

    const dialog = this.dialogRef()?.nativeElement;
    if (dialog && !dialog.open) {
      if (typeof dialog.showModal === 'function') {
        dialog.showModal();
      } else {
        dialog.setAttribute('open', '');
      }
    }

    this.exitBtnRef()?.nativeElement.focus();
  }

  protected toggleSound(): void {
    this.sound.toggle();
    if (this.sound.enabled()) {
      this.sound.playStepChime();
    }
  }

  protected onActionPointerDown(action: GuardedAction, event: PointerEvent): void {
    if (event.pointerType === 'mouse' && event.button !== 0) {
      return;
    }
    this.completedViaHold = null;
    this.clearHoldTimers();
    this.holdingAction.set(action);
    this.holdStep.set(1);
    this.showActionHint(action);

    const stepIntervalMs = Math.floor(SHOW_EXIT_HOLD_MS / HOLD_PROGRESS_STEPS);
    this.holdStepTimer = setInterval(() => {
      this.holdStep.update((step) => Math.min(HOLD_PROGRESS_STEPS, step + 1));
    }, stepIntervalMs);

    this.holdTimer = setTimeout(() => {
      this.clearHoldTimers();
      this.holdingAction.set(null);
      this.holdStep.set(0);
      this.completedViaHold = action;
      this.executeAction(action);
    }, SHOW_EXIT_HOLD_MS);
  }

  protected onActionPointerUp(): void {
    this.clearHoldTimers();
    this.holdingAction.set(null);
    this.holdStep.set(0);
  }

  protected onActionPointerCancel(): void {
    this.clearHoldTimers();
    this.holdingAction.set(null);
    this.holdStep.set(0);
  }

  protected onActionClick(action: GuardedAction): void {
    if (this.completedViaHold === action) {
      this.completedViaHold = null;
      return;
    }

    const now = Date.now();
    const lastTap = this.lastTapByAction[action];
    if (lastTap > 0 && now - lastTap <= SHOW_EXIT_DOUBLE_TAP_MS) {
      this.lastTapByAction[action] = 0;
      this.clearHoldTimers();
      this.holdingAction.set(null);
      this.holdStep.set(0);
      this.executeAction(action);
      return;
    }

    this.lastTapByAction[action] = now;
    this.showActionHint(action);
  }

  protected async toggleFullscreen(): Promise<void> {
    const doc = this.document;
    try {
      if (this.isOwnFullscreen()) {
        if (typeof doc.exitFullscreen === 'function') {
          await doc.exitFullscreen();
        }
        this.isFullscreen.set(false);
        return;
      }
      const stage = this.stageRef()?.nativeElement;
      if (stage && typeof stage.requestFullscreen === 'function') {
        await stage.requestFullscreen();
        this.isFullscreen.set(this.isOwnFullscreen());
      }
    } catch {
      // Graceful fallback: modal dialog already fills the viewport.
      this.isFullscreen.set(this.isOwnFullscreen());
    }
  }

  protected async requestExit(): Promise<void> {
    this.clearHoldTimers();
    this.clearHintTimer();
    this.holdingAction.set(null);
    this.holdStep.set(0);
    if (this.isOwnFullscreen() && typeof this.document.exitFullscreen === 'function') {
      try {
        await this.document.exitFullscreen();
      } catch {
        // Ignore fullscreen exit errors and still close show mode.
      }
    }
    if (this.closeOnExit()) this.closeDialogAndRestoreFocus();
    this.exit.emit();
  }

  protected onDialogCancel(event: Event): void {
    event.preventDefault();
    if (!this.isOwnFullscreen()) {
      void this.requestExit();
    }
  }

  protected onFullscreenChange(): void {
    this.isFullscreen.set(this.isOwnFullscreen());
  }

  ngOnDestroy(): void {
    this.clearHoldTimers();
    this.clearHintTimer();
    if (this.isOwnFullscreen() && typeof this.document.exitFullscreen === 'function') {
      void this.document.exitFullscreen().catch(() => undefined);
    }
    this.closeDialogAndRestoreFocus();
  }

  private executeAction(action: GuardedAction): void {
    if (action === 'exit') {
      void this.requestExit();
      return;
    }
    this.clearHintTimer();
    this.hintAction.set(null);
    this.resetBoard.emit();
  }

  private showActionHint(action: GuardedAction): void {
    this.hintAction.set(action);
    this.clearHintTimer();
    this.hintTimer = setTimeout(() => {
      this.hintTimer = null;
      if (this.holdingAction() !== action) {
        this.hintAction.set(null);
      }
    }, EXIT_HINT_HIDE_MS);
  }

  private clearHoldTimers(): void {
    if (this.holdTimer !== null) {
      clearTimeout(this.holdTimer);
      this.holdTimer = null;
    }
    if (this.holdStepTimer !== null) {
      clearInterval(this.holdStepTimer);
      this.holdStepTimer = null;
    }
  }

  private clearHintTimer(): void {
    if (this.hintTimer !== null) {
      clearTimeout(this.hintTimer);
      this.hintTimer = null;
    }
  }

  private isOwnFullscreen(): boolean {
    const stage = this.stageRef()?.nativeElement;
    return Boolean(stage && this.document.fullscreenElement === stage);
  }

  private closeDialogAndRestoreFocus(): void {
    const dialog = this.dialogRef()?.nativeElement;
    if (dialog) {
      if (dialog.open && typeof dialog.close === 'function') {
        dialog.close();
      } else if (dialog.hasAttribute('open')) {
        dialog.removeAttribute('open');
      }
    }
    if (!this.focusRestored) {
      this.focusRestored = true;
      const opener = this.openerElement;
      this.openerElement = null;
      if (opener?.isConnected) {
        opener.focus();
      }
    }
  }
}
