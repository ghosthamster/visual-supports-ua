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

@Component({
  selector: 'app-show-board',
  templateUrl: './show-board.html',
  styleUrl: './show-board.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:fullscreenchange)': 'onFullscreenChange()',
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
  private readonly dialogRef = viewChild<ElementRef<HTMLDialogElement>>('dialog');
  private readonly stageRef = viewChild<ElementRef<HTMLElement>>('stage');
  private readonly exitBtnRef = viewChild<ElementRef<HTMLButtonElement>>('exitBtn');

  private openerElement: HTMLElement | null = null;
  private focusRestored = false;

  protected readonly isFullscreen = signal(false);
  protected readonly fullscreenSupported = signal(
    typeof this.document.documentElement?.requestFullscreen === 'function',
  );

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
    if (this.isOwnFullscreen() && typeof this.document.exitFullscreen === 'function') {
      void this.document.exitFullscreen().catch(() => undefined);
    }
    this.closeDialogAndRestoreFocus();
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
