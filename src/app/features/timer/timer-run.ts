import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  input,
  OnInit,
  output,
  signal,
} from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { HideBrokenPicture } from '../../core/hide-broken-picture';
import { reducedMotionSignal } from '../boards/board-motion';
import { ShowSoundService } from '../boards/show-sound.service';
import { KidReturn } from '../kid-home/kid-return';
import {
  addTime,
  displaySeconds,
  formatClock,
  isRunning,
  MINUTE_MS,
  pauseTimer,
  remainingMs,
  resumeTimer,
  spokenDuration,
  startTimer,
  type TimerState,
  wedgePath,
} from './timer-clock';
import { pictogramUrl, type TimerSettings } from './timer-settings';
import type { TimerRunState } from './timer-session';
import { ScreenWakeLock } from './wake-lock.service';

/** How often the display refreshes. The time itself comes from timestamps, not from ticks. */
export const TIMER_TICK_MS = 250;
/** Tolerance around the 1-minute mark so normal tick jitter still announces, while a late resync skips it. */
const ONE_MINUTE_WINDOW_MS = TIMER_TICK_MS * 4;
const WEDGE_RADIUS = 86;

/** Full-screen visual timer: shrinking disc, optional digits, «Що потім?» picture, end chime. */
@Component({
  selector: 'app-timer-run',
  imports: [HideBrokenPicture, KidReturn],
  templateUrl: './timer-run.html',
  styleUrl: './timer-run.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[class.is-done]': 'done()',
    '[class.is-reduced-motion]': 'reducedMotion()',
    '[attr.data-color]': 'settings().color',
    '(document:visibilitychange)': 'tick()',
    '(window:pageshow)': 'tick()',
    '(document:pointerup)': 'unlockSound()',
    '(document:keydown)': 'onKeydown($event)',
    '(document:keyup)': 'onKeyup($event)',
  },
})
export class TimerRun implements OnInit {
  readonly settings = input.required<TimerSettings>();
  /** The timer to go on with after a reload; without it a new one starts. */
  readonly resume = input<TimerRunState | null>(null);
  /**
   * Opened from the child screen: no controls, because a child would add minutes without end, pause
   * or mute. The adult leaves with ✕ and starts another timer.
   */
  readonly child = input(false);
  /** Everything a reload needs, after each change (never on a mere tick). */
  readonly runChange = output<TimerRunState>();

  private readonly document = inject(DOCUMENT);
  private readonly wakeLock = inject(ScreenWakeLock);
  protected readonly sound = inject(ShowSoundService);
  protected readonly reducedMotion = reducedMotionSignal();

  private readonly state = signal<TimerState>(startTimer(0, 0));
  private readonly now = signal(Date.now());
  private warned = false;
  private chimed = false;

  protected readonly digitsShown = signal(false);
  protected readonly announcement = signal('');

  protected readonly remaining = computed(() => remainingMs(this.state(), this.now()));
  protected readonly done = computed(() => this.remaining() <= 0);
  protected readonly paused = computed(() => !isRunning(this.state()) && !this.done());
  protected readonly fraction = computed(() => {
    const total = this.state().totalMs;
    return total > 0 ? Math.min(1, this.remaining() / total) : 0;
  });
  protected readonly path = computed(() => wedgePath(this.fraction(), WEDGE_RADIUS));
  protected readonly seconds = computed(() => displaySeconds(this.remaining()));
  protected readonly digits = computed(() => formatClock(this.seconds()));
  protected readonly timerLabel = computed(() =>
    this.done() ? 'Час вийшов' : `Залишилося: ${spokenDuration(this.seconds())}`,
  );
  protected readonly thenUrl = computed(() => {
    const then = this.settings().then;
    return then ? pictogramUrl(then.arasaacId) : '';
  });

  /** After a reload most browsers allow sound only once somebody touches the page. */
  private soundLocked = false;

  constructor() {
    effect(() =>
      this.runChange.emit({
        timer: this.state(),
        digits: this.digitsShown(),
        sound: this.sound.enabled(),
        look: { color: this.settings().color, then: this.settings().then },
      }),
    );
    const intervalId = setInterval(() => this.tick(), TIMER_TICK_MS);
    inject(DestroyRef).onDestroy(() => {
      clearInterval(intervalId);
      this.sound.stopAll();
      void this.wakeLock.release();
    });
  }

  /** Inputs are set by now, so the timer starts the moment the view appears. */
  ngOnInit(): void {
    const now = Date.now();
    const saved = this.resume();
    const state = saved?.timer ?? startTimer(this.settings().durationSec * 1000, now);
    this.state.set(state);
    this.now.set(now);
    this.digitsShown.set(saved?.digits ?? this.settings().showDigits);
    this.warned = remainingMs(state, now) <= MINUTE_MS;
    this.soundLocked = saved !== null;
    if (remainingMs(state, now) <= 0) {
      // It ended while the page was away: show the end, but no sound this late.
      this.chimed = true;
      this.state.set(pauseTimer(state, now));
      this.announceEnd();
    } else if (isRunning(state)) {
      void this.wakeLock.acquire();
    }
    // Some browsers allow sound at once.
    if (saved && !this.done() && this.sound.enabled()) this.sound.unlock();
  }

  /** The first touch after a reload lets the end chime play when its time comes. */
  protected unlockSound(): void {
    if (!this.soundLocked) return;
    this.soundLocked = false;
    if (this.sound.enabled()) this.sound.unlock();
  }

  /** Re-reads the clock. Also runs when the tab becomes visible again after being in the background. */
  protected tick(): void {
    const now = Date.now();
    this.now.set(now);
    const state = this.state();
    if (!isRunning(state)) return;
    const remaining = remainingMs(state, now);
    if (remaining <= 0) {
      this.finish(now);
    } else if (!this.warned && remaining <= MINUTE_MS) {
      this.warned = true;
      if (MINUTE_MS - remaining < ONE_MINUTE_WINDOW_MS) {
        this.announcement.set('Залишилась 1 хвилина.');
      }
    }
  }

  protected togglePause(): void {
    const now = Date.now();
    const state = this.state();
    if (this.done()) return;
    if (remainingMs(state, now) <= 0) {
      this.now.set(now);
      this.finish(now);
      return;
    }
    if (isRunning(state)) {
      this.state.set(pauseTimer(state, now));
      this.announcement.set('Пауза.');
      void this.wakeLock.release();
    } else {
      this.state.set(resumeTimer(state, now));
      this.announcement.set('Таймер іде далі.');
      void this.wakeLock.acquire();
    }
    this.now.set(now);
  }

  protected addMinute(): void {
    const now = Date.now();
    const current = this.state();
    const expired = remainingMs(current, now) <= 0;
    // Freeze elapsed at the original deadline before extending so overdue seconds do not eat into +1 min.
    let state = expired ? pauseTimer(current, now) : current;
    state = addTime(state, MINUTE_MS);
    this.sound.stopAll();
    // Extending a finished timer starts it again; extending a paused one leaves it paused.
    if (expired) {
      state = resumeTimer(state, now);
      this.chimed = false;
      void this.wakeLock.acquire();
    }
    this.state.set(state);
    this.now.set(now);
    this.warned = remainingMs(state, now) <= MINUTE_MS;
    this.announcement.set('Додано 1 хвилину.');
  }

  protected toggleDigits(): void {
    this.digitsShown.update((v) => !v);
  }

  protected toggleSound(): void {
    this.sound.toggle();
    if (this.sound.enabled()) {
      // A user gesture: also the right moment to create the AudioContext.
      this.sound.unlock();
      this.sound.playStepChime();
    } else {
      this.sound.stopAll();
    }
  }

  protected onKeydown(event: KeyboardEvent): void {
    this.unlockSound();
    if (!this.isPauseKey(event)) return;
    event.preventDefault();
    if (!event.repeat) this.togglePause();
  }

  /** Firefox activates a focused button on keyup; swallow it so Space only pauses. */
  protected onKeyup(event: KeyboardEvent): void {
    if (this.isPauseKey(event)) event.preventDefault();
  }

  /**
   * Space pauses unless it is meant for a control that has focus (a button, a field), which keeps
   * its own Space behaviour. The corner exit button holds focus on open and does nothing with Space.
   */
  private isPauseKey(event: KeyboardEvent): boolean {
    if (this.child() || event.key !== ' ' || event.ctrlKey || event.metaKey || event.altKey)
      return false;
    const target = event.target;
    if (!(target instanceof this.document.defaultView!.HTMLElement)) return true;
    if (target.closest('.show-btn--exit')) return true;
    return !target.closest('button, a, input, select, textarea, [contenteditable]');
  }

  private finish(now: number): void {
    this.state.set(pauseTimer(this.state(), now));
    void this.wakeLock.release();
    if (this.chimed) return;
    this.chimed = true;
    this.announceEnd();
    // A chime started now would wait for the first touch and sound long after the end.
    if (!this.soundLocked || this.sound.ready()) this.sound.playTimerChime();
  }

  private announceEnd(): void {
    const then = this.settings().then;
    this.announcement.set(
      then ? `Час вийшов. Готово! Далі: ${then.label}.` : 'Час вийшов. Готово!',
    );
  }
}
