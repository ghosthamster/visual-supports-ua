import { DOCUMENT } from '@angular/common';
import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  input,
  OnDestroy,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { prefersReducedMotion } from '../board-motion';
import { ShowSoundService } from '../show-sound.service';

export const SHOW_EXIT_HOLD_MS = 1000;
export const SHOW_EXIT_DOUBLE_TAP_MS = 450;
const EXIT_HINT_HIDE_MS = 2600;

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

  readonly exit = output<void>();

  private readonly document = inject(DOCUMENT);
  protected readonly sound = inject(ShowSoundService);
  private readonly dialogRef = viewChild<ElementRef<HTMLDialogElement>>('dialog');
  private readonly stageRef = viewChild<ElementRef<HTMLElement>>('stage');
  private readonly exitBtnRef = viewChild<ElementRef<HTMLButtonElement>>('exitBtn');

  private openerElement: HTMLElement | null = null;
  private focusRestored = false;
  private holdTimer: ReturnType<typeof setTimeout> | null = null;
  private hintTimer: ReturnType<typeof setTimeout> | null = null;
  private lastTapTimestamp = 0;
  private exitedViaHold = false;

  protected readonly isFullscreen = signal(false);
  protected readonly fullscreenSupported = signal(
    typeof this.document.documentElement?.requestFullscreen === 'function',
  );
  protected readonly holdingExit = signal(false);
  protected readonly exitHintVisible = signal(false);
  protected readonly reducedMotion = prefersReducedMotion(this.document);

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

  protected onExitPointerDown(event: PointerEvent): void {
    if (event.pointerType === 'mouse' && event.button !== 0) {
      return;
    }
    this.exitedViaHold = false;
    this.clearHoldTimer();
    this.holdingExit.set(true);
    this.showExitHint();

    this.holdTimer = setTimeout(() => {
      this.holdTimer = null;
      this.holdingExit.set(false);
      this.exitedViaHold = true;
      void this.requestExit();
    }, SHOW_EXIT_HOLD_MS);
  }

  protected onExitPointerUp(): void {
    this.clearHoldTimer();
    this.holdingExit.set(false);
  }

  protected onExitPointerCancel(): void {
    this.clearHoldTimer();
    this.holdingExit.set(false);
  }

  protected onExitClick(): void {
    if (this.exitedViaHold) {
      this.exitedViaHold = false;
      return;
    }

    const now = Date.now();
    if (this.lastTapTimestamp > 0 && now - this.lastTapTimestamp <= SHOW_EXIT_DOUBLE_TAP_MS) {
      this.lastTapTimestamp = 0;
      this.clearHoldTimer();
      this.holdingExit.set(false);
      void this.requestExit();
      return;
    }

    this.lastTapTimestamp = now;
    this.showExitHint();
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
    this.clearHoldTimer();
    this.clearHintTimer();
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
    this.clearHoldTimer();
    this.clearHintTimer();
    if (this.isOwnFullscreen() && typeof this.document.exitFullscreen === 'function') {
      void this.document.exitFullscreen().catch(() => undefined);
    }
    this.closeDialogAndRestoreFocus();
  }

  private showExitHint(): void {
    this.exitHintVisible.set(true);
    this.clearHintTimer();
    this.hintTimer = setTimeout(() => {
      this.hintTimer = null;
      if (!this.holdingExit()) {
        this.exitHintVisible.set(false);
      }
    }, EXIT_HINT_HIDE_MS);
  }

  private clearHoldTimer(): void {
    if (this.holdTimer !== null) {
      clearTimeout(this.holdTimer);
      this.holdTimer = null;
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
