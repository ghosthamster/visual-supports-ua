import { DOCUMENT } from '@angular/common';
import {
  afterNextRender,
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  Injector,
  input,
  OnDestroy,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { isAssistiveClick } from '../../../core/assistive-click';
import { ignoreHoldRelease } from '../../../core/hold-release';
import { reducedMotionSignal } from '../board-motion';
import { ShowSoundService } from '../show-sound.service';

export const SHOW_EXIT_HOLD_MS = 1000;
export const SHOW_EXIT_DOUBLE_TAP_MS = 450;
/**
 * The same second press from the keyboard, a switch or a screen reader. Its user hears the hint
 * first and cannot press twice in a moment. A finger or a mouse never gets this much time.
 */
export const SHOW_EXIT_ASSISTIVE_MS = 8000;
const EXIT_HINT_HIDE_MS = 2600;
const HOLD_PROGRESS_STEPS = 3;
/** How long after pointerup a hold-completion marker may swallow the trailing click. */
const HOLD_CLICK_GRACE_MS = 400;
/** Safety expiry while the finger is still down after a completed hold (button may unmount, so no pointerup). */
const HOLD_COMPLETE_SAFETY_MS = 3000;

type GuardedAction = 'exit' | 'reset';

@Component({
  selector: 'app-show-board',
  templateUrl: './show-board.html',
  styleUrl: './show-board.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [
    {
      provide: ShowSoundService,
      useFactory: () => {
        const inherited = inject(ShowSoundService, { optional: true, skipSelf: true });
        if (inherited) {
          return inherited;
        }
        const own = new ShowSoundService();
        inject(DestroyRef).onDestroy(() => own.ngOnDestroy());
        return own;
      },
    },
  ],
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
  /** Show the corner sound button. Hosts that own their sound setting (the timer) hide it. */
  readonly soundToggle = input<boolean>(true);

  /** When provided, the host owns speech instead of the default chime. */
  readonly speechEnabled = input<boolean>();
  readonly speechEnabledChange = output<boolean>();
  /** When provided, the corner button switches the host's feedback sounds (games), not the chime. */
  readonly cuesEnabled = input<boolean>();
  readonly cuesEnabledChange = output<boolean>();
  protected readonly soundEnabled = computed(
    () => this.speechEnabled() ?? this.cuesEnabled() ?? this.sound.enabled(),
  );
  protected readonly soundLabel = computed(() => {
    const action = this.soundEnabled() ? 'Вимкнути' : 'Увімкнути';
    if (this.speechEnabled() !== undefined) return action + ' озвучення';
    return this.cuesEnabled() === undefined ? action + ' м’який звук' : 'Звукові сигнали';
  });

  readonly exit = output<void>();
  readonly resetBoard = output<void>();

  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  protected readonly sound = inject(ShowSoundService);
  private readonly dialogRef = viewChild<ElementRef<HTMLDialogElement>>('dialog');
  private readonly stageRef = viewChild<ElementRef<HTMLElement>>('stage');
  private readonly contentRef = viewChild<ElementRef<HTMLElement>>('content');
  private readonly resetBtnRef = viewChild<ElementRef<HTMLButtonElement>>('resetBtn');

  /** The control of the view that had the focus last. */
  private lastFocused: Element | null = null;
  private contentChanges?: MutationObserver;
  private quietFocus?: AbortController;
  private openerElement: HTMLElement | null = null;
  private focusRestored = false;
  private holdTimer: ReturnType<typeof setTimeout> | null = null;
  private holdStepTimer: ReturnType<typeof setInterval> | null = null;
  private hintTimer: ReturnType<typeof setTimeout> | null = null;
  private lastTapByAction: Record<GuardedAction, number> = { exit: 0, reset: 0 };
  private completedViaHold: GuardedAction | null = null;
  private completedViaHoldTimer: ReturnType<typeof setTimeout> | null = null;
  private pointerIsDown = false;

  protected readonly isFullscreen = signal(false);
  protected readonly fullscreenSupported = signal(
    typeof this.document.documentElement?.requestFullscreen === 'function',
  );
  protected readonly holdingAction = signal<GuardedAction | null>(null);
  protected readonly hintAction = signal<GuardedAction | null>(null);
  protected readonly holdStep = signal(0);
  private lastAssistiveTap: Record<GuardedAction, number> = { exit: 0, reset: 0 };
  /** The hint asks a user who cannot hold for the second press. */
  private readonly pressAgain = signal<GuardedAction | null>(null);
  protected readonly reducedMotion = reducedMotionSignal();

  protected readonly holdStepScale = computed(() =>
    Math.min(1, this.holdStep() / HOLD_PROGRESS_STEPS),
  );

  protected readonly exitHintText = computed(() => {
    if (this.reducedMotion() && this.holdingAction() === 'exit' && this.holdStep() > 0) {
      return `Утримуйте… ${this.holdStep()}/${HOLD_PROGRESS_STEPS} (або Esc / двічі Enter)`;
    }
    if (this.pressAgain() === 'exit') return 'Натисніть ще раз, щоб вийти';
    return 'Утримуйте, щоб вийти (або Esc / двічі Enter)';
  });

  protected readonly resetHintText = computed(() => {
    if (this.reducedMotion() && this.holdingAction() === 'reset' && this.holdStep() > 0) {
      return `Утримуйте… ${this.holdStep()}/${HOLD_PROGRESS_STEPS}`;
    }
    if (this.pressAgain() === 'reset') return 'Натисніть ще раз, щоб скинути';
    return 'Утримуйте або двічі натисніть, щоб скинути';
  });

  constructor() {
    // A host that speaks owns the sound button: a chime switched on before would join its voice.
    effect(() => {
      if (this.speechEnabled() !== undefined) this.sound.setEnabled(false);
    });
    effect(() => {
      if (this.showReset()) return;
      // Removing the button can skip pointerup. Its gesture must not affect new progress.
      this.lastTapByAction.reset = 0;
      this.lastAssistiveTap.reset = 0;
      if (this.holdingAction() === 'reset' || this.completedViaHold === 'reset') {
        this.onActionPointerCancelled();
      }
      if (this.hintAction() === 'reset') {
        this.clearHintTimer();
        this.hintAction.set(null);
      }
    });
  }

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

    // The view inside is drawn after this one.
    afterNextRender(() => this.focusStart(), { injector: this.injector });
    this.watchContent();
  }

  protected onContentFocus({ target }: FocusEvent): void {
    this.lastFocused = target as Element;
  }

  /** A pressed button that goes away («Ще раз») takes the focus with it: go on from the start. */
  private watchContent(): void {
    const content = this.contentRef()?.nativeElement;
    if (!content || typeof MutationObserver === 'undefined') return;
    this.contentChanges = new MutationObserver(() => {
      const { activeElement, body } = this.document;
      if (activeElement && activeElement !== body) return;
      if (!this.lastFocused || this.lastFocused.isConnected) return;
      this.focusStart();
    });
    this.contentChanges.observe(content, { childList: true, subtree: true });
  }

  /**
   * Where the child starts: the first card that is still open, or a heading. Never the exit, nor a
   * button that undoes something: a press too many must harm nothing. A view marks its own place
   * with `data-start`: a control, a heading, or the element that holds its cards. Nothing scrolls,
   * so a card out of sight is passed over: nobody should press what they cannot see.
   */
  private focusStart(): void {
    const content = this.contentRef()?.nativeElement;
    if (!content || !this.dialogRef()?.nativeElement.open) return;
    const active = this.document.activeElement;
    // The view has chosen a place itself.
    if (active && active !== content && content.contains(active)) return;
    const marked = content.querySelector<HTMLElement>('[data-start]');
    const cards = marked?.matches('button')
      ? [marked]
      : (marked ?? content).querySelectorAll<HTMLElement>(
          marked ? 'button:enabled' : 'app-symbol-card button:enabled',
        );
    const card = [...cards].find((button) => button.getAttribute('aria-pressed') !== 'true');
    const places = [
      card && this.inSight(card) ? card : null,
      marked,
      ...content.querySelectorAll<HTMLElement>('h1, h2'),
      content,
    ];
    for (const place of places) {
      if (!place) continue;
      if (!place.matches('button, [tabindex]')) place.tabIndex = -1;
      place.focus({ preventScroll: true });
      if (this.document.activeElement !== place) continue;
      if (this.untouchedOnTouchScreen()) this.hideRingUntilKey(place);
      return;
    }
  }

  /**
   * After a reload a browser cannot know how the page is used, and shows the ring to be safe: on a
   * tablet the child would see a frame that nobody has asked for.
   */
  private untouchedOnTouchScreen(): boolean {
    const view = this.document.defaultView;
    return (
      view?.navigator.userActivation?.hasBeenActive === false &&
      !!view.matchMedia?.('(hover: none)').matches
    );
  }

  /** The focus stays where it is, and the first key (a keyboard, a switch) shows it. */
  private hideRingUntilKey(place: HTMLElement): void {
    this.quietFocus?.abort();
    const stop = (this.quietFocus = new AbortController());
    place.setAttribute('data-quiet-focus', '');
    this.document.addEventListener(
      'keydown',
      () => {
        place.removeAttribute('data-quiet-focus');
        stop.abort();
      },
      { capture: true, signal: stop.signal },
    );
  }

  private inSight(element: Element): boolean {
    const { top, bottom } = element.getBoundingClientRect();
    const middle = (top + bottom) / 2;
    return middle >= 0 && middle <= (this.document.defaultView?.innerHeight ?? 0);
  }

  protected toggleSound(): void {
    if (this.speechEnabled() !== undefined) {
      this.speechEnabledChange.emit(!this.speechEnabled());
      return;
    }
    if (this.cuesEnabled() !== undefined) {
      this.cuesEnabledChange.emit(!this.cuesEnabled());
      return;
    }
    this.sound.toggle();
    if (this.sound.enabled()) {
      this.sound.playStepChime();
    }
  }

  protected onActionPointerDown(action: GuardedAction, event: PointerEvent): void {
    if (event.pointerType === 'mouse' && event.button !== 0) {
      return;
    }
    this.clearCompletedViaHold();
    this.pointerIsDown = true;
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
      this.armCompletedViaHold(action, HOLD_COMPLETE_SAFETY_MS);
      ignoreHoldRelease(this.document.defaultView);
      this.executeAction(action);
    }, SHOW_EXIT_HOLD_MS);
  }

  protected onActionPointerUp(): void {
    this.pointerIsDown = false;
    this.clearHoldTimers();
    this.holdingAction.set(null);
    this.holdStep.set(0);
    if (this.completedViaHold !== null) {
      // The trailing click (if any) fires right after pointerup; if none comes (e.g. the button
      // unmounted), expire the marker so it cannot swallow the next genuine tap.
      this.armCompletedViaHold(this.completedViaHold, HOLD_CLICK_GRACE_MS);
    }
  }

  protected onActionPointerCancel(): void {
    this.clearHoldTimers();
    this.holdingAction.set(null);
    this.holdStep.set(0);
    // Touch pointers fire pointerleave right after pointerup but before click, so only treat a
    // leave as "no click will follow" while the pointer is still pressed.
    if (this.pointerIsDown) {
      this.pointerIsDown = false;
      this.clearCompletedViaHold();
    }
  }

  protected onActionPointerCancelled(): void {
    this.pointerIsDown = false;
    this.clearCompletedViaHold();
    this.onActionPointerCancel();
  }

  protected onActionClick(action: GuardedAction, event: Event): void {
    if (this.completedViaHold === action) {
      this.clearCompletedViaHold();
      return;
    }

    const now = Date.now();
    // The long wait needs both presses to be such: one key press must not arm a child's single tap.
    const assistive = isAssistiveClick(event);
    const lastTaps = assistive ? this.lastAssistiveTap : this.lastTapByAction;
    const wait = assistive ? SHOW_EXIT_ASSISTIVE_MS : SHOW_EXIT_DOUBLE_TAP_MS;
    const lastTap = lastTaps[action];
    if (lastTap > 0 && now - lastTap <= wait) {
      lastTaps[action] = 0;
      this.clearHoldTimers();
      this.holdingAction.set(null);
      this.holdStep.set(0);
      this.executeAction(action);
      return;
    }

    lastTaps[action] = now;
    this.showActionHint(action, assistive);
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
    this.contentChanges?.disconnect();
    this.quietFocus?.abort();
    this.clearCompletedViaHold();
    this.clearHoldTimers();
    this.clearHintTimer();
    if (this.isOwnFullscreen() && typeof this.document.exitFullscreen === 'function') {
      void this.document.exitFullscreen().catch(() => undefined);
    }
    this.closeDialogAndRestoreFocus();
  }

  private executeAction(action: GuardedAction): void {
    this.pressAgain.set(null);
    if (action === 'exit') {
      void this.requestExit();
      return;
    }
    this.clearHintTimer();
    this.hintAction.set(null);
    // The reset button unmounts once nothing is left to reset, and there is a new start.
    const resetBtn = this.resetBtnRef()?.nativeElement;
    const resetHadFocus = resetBtn !== undefined && this.document.activeElement === resetBtn;
    this.resetBoard.emit();
    if (resetHadFocus) {
      afterNextRender(() => this.focusStart(), { injector: this.injector });
    }
  }

  private armCompletedViaHold(action: GuardedAction, ttlMs: number): void {
    this.clearCompletedViaHold();
    this.completedViaHold = action;
    this.completedViaHoldTimer = setTimeout(() => this.clearCompletedViaHold(), ttlMs);
  }

  private clearCompletedViaHold(): void {
    this.completedViaHold = null;
    if (this.completedViaHoldTimer !== null) {
      clearTimeout(this.completedViaHoldTimer);
      this.completedViaHoldTimer = null;
    }
  }

  /** `pressAgain`: the hint changes its words, so that a screen reader says it, and stays as long as
   * the second press counts. */
  private showActionHint(action: GuardedAction, pressAgain = false): void {
    this.hintAction.set(action);
    this.pressAgain.set(pressAgain ? action : null);
    this.clearHintTimer();
    this.hintTimer = setTimeout(() => {
      this.hintTimer = null;
      this.pressAgain.set(null);
      if (this.holdingAction() !== action) {
        this.hintAction.set(null);
      }
    }, pressAgain ? SHOW_EXIT_ASSISTIVE_MS : EXIT_HINT_HIDE_MS);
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
