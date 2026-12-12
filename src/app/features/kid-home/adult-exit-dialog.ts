import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  DOCUMENT,
  ElementRef,
  inject,
  InjectionToken,
  OnDestroy,
  output,
  signal,
  viewChild,
} from '@angular/core';

export interface AdultChallenge {
  readonly a: number;
  readonly b: number;
  readonly answer: number;
}

export function generateAdultChallenge(random: () => number = Math.random): AdultChallenge {
  const a = 4 + Math.floor(random() * 6); // 4..9
  const b = 3 + Math.floor(random() * 7); // 3..9
  return { a, b, answer: a + b };
}

/** Injectable challenge generator so unit tests can supply deterministic questions if desired. */
export const ADULT_CHALLENGE_GENERATOR = new InjectionToken<() => AdultChallenge>(
  'ADULT_CHALLENGE_GENERATOR',
  {
    providedIn: 'root',
    factory: () => generateAdultChallenge,
  },
);

/**
 * Accessible native `<dialog>` («Вихід для дорослого») that asks a quick addition question
 * before ending the child session. Escape closes only the dialog without exiting kid mode.
 */
@Component({
  selector: 'app-adult-exit-dialog',
  templateUrl: './adult-exit-dialog.html',
  styleUrl: './adult-exit-dialog.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdultExitDialog implements OnDestroy {
  private readonly document = inject(DOCUMENT);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly generateChallenge = inject(ADULT_CHALLENGE_GENERATOR);
  private readonly dialogRef = viewChild<ElementRef<HTMLDialogElement>>('dialog');
  private readonly inputRef = viewChild<ElementRef<HTMLInputElement>>('answerInput');

  readonly confirmed = output<void>();

  protected readonly challenge = signal<AdultChallenge>(this.generateChallenge());
  protected readonly answer = signal('');
  protected readonly error = signal('');
  protected readonly isOpen = signal(false);

  private opener: HTMLElement | null = null;

  open(opener?: HTMLElement | null): void {
    const active = this.document.activeElement;
    this.opener = opener ?? (active instanceof HTMLElement ? active : null);
    this.challenge.set(this.generateChallenge());
    this.answer.set('');
    this.error.set('');
    this.isOpen.set(true);
    // Zoneless: render the new question before the dialog becomes visible, so nobody (a person,
    // a screen reader or a test) ever sees the previous question in an open dialog.
    this.cdr.detectChanges();

    const dialog = this.dialogRef()?.nativeElement;
    if (dialog && !dialog.open) {
      if (typeof dialog.showModal === 'function') {
        dialog.showModal();
      } else {
        dialog.setAttribute('open', '');
      }
    }

    const input = this.inputRef()?.nativeElement;
    if (input) {
      input.value = '';
      input.focus();
    }
  }

  close(restoreFocus = true): void {
    this.isOpen.set(false);
    const dialog = this.dialogRef()?.nativeElement;
    if (dialog) {
      if (dialog.open && typeof dialog.close === 'function') {
        dialog.close();
      } else if (dialog.hasAttribute('open')) {
        dialog.removeAttribute('open');
      }
    }
    const opener = this.opener;
    this.opener = null;
    if (restoreFocus && opener?.isConnected) {
      opener.focus();
    }
  }

  protected onAnswerInput(value: string): void {
    this.answer.set(value);
    if (this.error()) this.error.set('');
  }

  protected onCancel(event: Event): void {
    event.preventDefault();
    this.close(true);
  }

  protected onSubmit(event: Event): void {
    event.preventDefault();
    const trimmed = this.answer().trim();
    if (!/^\d+$/.test(trimmed) || Number(trimmed) !== this.challenge().answer) {
      this.error.set('Неправильна відповідь. Спробуйте ще раз.');
      const input = this.inputRef()?.nativeElement;
      if (input) {
        input.focus();
        input.select();
      }
      return;
    }

    this.close(false);
    this.confirmed.emit();
  }

  ngOnDestroy(): void {
    this.close(false);
  }
}
