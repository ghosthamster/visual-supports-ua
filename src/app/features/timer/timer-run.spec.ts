import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ShowSoundService } from '../boards/show-sound.service';
import { TIMER_TICK_MS, TimerRun } from './timer-run';
import { DEFAULT_TIMER_SETTINGS, type TimerSettings } from './timer-settings';
import type { TimerRunState } from './timer-session';
import { ScreenWakeLock } from './wake-lock.service';

describe('TimerRun', () => {
  let fixture: ComponentFixture<TimerRun>;
  let root: HTMLElement;
  const sound = {
    enabled: signal(true),
    toggle: vi.fn(),
    unlock: vi.fn(),
    playStepChime: vi.fn(),
    playTimerChime: vi.fn(),
    ready: vi.fn(() => false),
    stopAll: vi.fn(),
  };
  const wakeLock = { acquire: vi.fn(async () => true), release: vi.fn(async () => undefined) };

  const changes: TimerRunState[] = [];

  function create(settings: Partial<TimerSettings> = {}, resume?: TimerRunState): void {
    fixture = TestBed.createComponent(TimerRun);
    changes.length = 0;
    fixture.componentInstance.runChange.subscribe((state) => changes.push(state));
    if (resume) fixture.componentRef.setInput('resume', resume);
    fixture.componentRef.setInput('settings', { ...DEFAULT_TIMER_SETTINGS, ...settings });
    fixture.detectChanges();
    root = fixture.nativeElement;
  }

  /** Moves the clock forward with real tick callbacks, then re-renders. */
  function advance(ms: number): void {
    vi.advanceTimersByTime(ms);
    fixture.detectChanges();
  }

  const timerEl = () => root.querySelector<HTMLElement>('[role="timer"]')!;
  const status = () => root.querySelector('[role="status"].sr-only')!.textContent!.trim();
  const button = (name: RegExp) =>
    Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
      name.test(b.textContent!.trim() + (b.getAttribute('aria-label') ?? '')),
    )!;
  const wedge = () => root.querySelector('.wedge')?.getAttribute('d') ?? null;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-03-02T08:00:00Z'));
    sound.enabled.set(true);
    vi.clearAllMocks();
    TestBed.configureTestingModule({
      providers: [
        { provide: ShowSoundService, useValue: sound },
        { provide: ScreenWakeLock, useValue: wakeLock },
      ],
    });
  });

  afterEach(() => {
    fixture?.destroy();
    vi.useRealTimers();
  });

  it('is a labelled, non-chatty timer and hides the digits by default', () => {
    create({ durationSec: 120 });
    expect(timerEl().getAttribute('aria-live')).toBe('off');
    expect(timerEl().getAttribute('aria-label')).toBe('Залишилося: 2 хвилини');
    expect(root.querySelector('.digits')).toBeNull();
    expect(button(/Цифри/).getAttribute('aria-pressed')).toBe('false');
    expect(wakeLock.acquire).toHaveBeenCalledTimes(1);
  });

  it('shows mm:ss when the teacher turns digits on, and when saved settings ask for it', () => {
    create({ durationSec: 90 });
    button(/Цифри/).click();
    fixture.detectChanges();
    expect(root.querySelector('.digits')?.textContent?.trim()).toBe('01:30');
    advance(30_000);
    expect(root.querySelector('.digits')?.textContent?.trim()).toBe('01:00');
    fixture.destroy();

    create({ durationSec: 90, showDigits: true });
    expect(root.querySelector('.digits')?.textContent?.trim()).toBe('01:30');
  });

  it('shrinks the disc as time passes, from the real clock', () => {
    create({ durationSec: 100 });
    // Full disc: an arc that closes the circle.
    expect(wedge()).toContain('A86 86 0 1 0 100 186');
    advance(50_000);
    expect(wedge()).toBe('M100 100 L100 14 A86 86 0 0 0 100 186 Z');
    advance(25_000);
    expect(wedge()).toBe('M100 100 L100 14 A86 86 0 0 0 14 100 Z');
  });

  it('pauses and resumes, releasing and re-taking the wake lock', () => {
    create({ durationSec: 60, showDigits: true });
    advance(10_000);
    button(/Пауза/).click();
    fixture.detectChanges();
    expect(root.textContent).toContain('Пауза');
    expect(wakeLock.release).toHaveBeenCalledTimes(1);
    expect(status()).toBe('Пауза.');
    advance(30_000);
    expect(root.querySelector('.digits')?.textContent?.trim()).toBe('00:50');
    button(/Продовжити/).click();
    fixture.detectChanges();
    expect(wakeLock.acquire).toHaveBeenCalledTimes(2);
    advance(10_000);
    expect(root.querySelector('.digits')?.textContent?.trim()).toBe('00:40');
  });

  it('adds a minute', () => {
    create({ durationSec: 60, showDigits: true });
    advance(30_000);
    button(/\+1 хв/).click();
    fixture.detectChanges();
    expect(root.querySelector('.digits')?.textContent?.trim()).toBe('01:30');
    expect(status()).toBe('Додано 1 хвилину.');
  });

  it('resyncs from timestamps after the tab was in the background, without ticks', () => {
    create({ durationSec: 300, showDigits: true });
    // The tab was hidden: no ticks ran, but five real minutes... of which 3 passed.
    vi.setSystemTime(Date.now() + 3 * 60_000);
    expect(root.querySelector('.digits')?.textContent?.trim()).toBe('05:00');
    document.dispatchEvent(new Event('visibilitychange'));
    fixture.detectChanges();
    expect(root.querySelector('.digits')?.textContent?.trim()).toBe('02:00');
    expect(timerEl().getAttribute('aria-label')).toBe('Залишилося: 2 хвилини');
  });

  it('announces politely when one minute is left, once', () => {
    create({ durationSec: 150 });
    expect(status()).toBe('');
    advance(89_000);
    expect(status()).toBe('');
    advance(1_000 + TIMER_TICK_MS);
    expect(status()).toBe('Залишилась 1 хвилина.');
    expect(root.querySelector('[role="status"].sr-only')!.getAttribute('aria-live')).toBe('polite');
  });

  it('does not announce a minute for a timer that is one minute long', () => {
    create({ durationSec: 60 });
    advance(5_000);
    expect(status()).toBe('');
  });

  it('skips the 1-minute warning when a background resync lands well past 1 minute (e.g. 10s left)', () => {
    create({ durationSec: 180, showDigits: true });
    // Tab returns from background with only 10 seconds remaining.
    vi.setSystemTime(Date.now() + 170_000);
    document.dispatchEvent(new Event('visibilitychange'));
    fixture.detectChanges();
    expect(root.querySelector('.digits')?.textContent?.trim()).toBe('00:10');
    expect(status()).toBe('');
    // Subsequent ticks still do not emit the stale 1-minute announcement.
    advance(1_000);
    expect(status()).toBe('');
  });

  it('finishes: gentle chime once, «Готово!», next picture big, wake lock released', () => {
    create({ durationSec: 60, then: { arasaacId: 6061, label: 'пити' } });
    const img = root.querySelector<HTMLImageElement>('.then img')!;
    expect(img.getAttribute('crossorigin')).toBe('anonymous');
    expect(img.getAttribute('src')).toBe('https://static.arasaac.org/pictograms/6061/6061_500.png');
    expect(root.textContent).not.toContain('Готово!');

    advance(59_000);
    expect(sound.playTimerChime).not.toHaveBeenCalled();
    advance(2_000);

    expect(sound.playTimerChime).toHaveBeenCalledTimes(1);
    expect(root.querySelector('.done-label')?.textContent?.trim()).toBe('Готово!');
    expect(root.querySelector('.wedge')).toBeNull();
    expect(root.querySelector('.then-kicker')?.textContent?.trim()).toBe('Тепер');
    expect(status()).toBe('Час вийшов. Готово! Далі: пити.');
    expect(timerEl().getAttribute('aria-label')).toBe('Час вийшов');
    expect(wakeLock.release).toHaveBeenCalled();
    expect(root.matches('.is-done')).toBe(true);
    // Pause makes no sense now; later ticks never chime again.
    expect(root.textContent).not.toContain('Пауза');
    advance(30_000);
    expect(sound.playTimerChime).toHaveBeenCalledTimes(1);
  });

  it('finishes without a picture', () => {
    create({ durationSec: 5 });
    advance(6_000);
    expect(root.querySelector('.done-label')).toBeTruthy();
    expect(root.querySelector('.then')).toBeNull();
    expect(status()).toBe('Час вийшов. Готово!');
  });

  it('can be extended after it finished: it stops any chime, runs again and chimes again', () => {
    create({ durationSec: 5, showDigits: true });
    advance(6_000);
    expect(sound.playTimerChime).toHaveBeenCalledTimes(1);
    button(/\+1 хв/).click();
    fixture.detectChanges();
    expect(sound.stopAll).toHaveBeenCalledTimes(1);
    expect(root.querySelector('.done-label')).toBeNull();
    expect(root.querySelector('.digits')?.textContent?.trim()).toBe('01:00');
    expect(wakeLock.acquire).toHaveBeenCalledTimes(2);
    advance(61_000);
    expect(root.querySelector('.done-label')).toBeTruthy();
    expect(sound.playTimerChime).toHaveBeenCalledTimes(2);
  });

  it('gives a full 01:00 when +1 хв is clicked 5s past expiry before the next tick', () => {
    create({ durationSec: 10, showDigits: true });
    // Clock jumped 5s past the 10s deadline before any tick ran.
    vi.setSystemTime(Date.now() + 15_000);
    button(/\+1 хв/).click();
    fixture.detectChanges();
    expect(root.querySelector('.done-label')).toBeNull();
    expect(root.querySelector('.digits')?.textContent?.trim()).toBe('01:00');
    expect(status()).toBe('Додано 1 хвилину.');
    expect(sound.stopAll).toHaveBeenCalledTimes(1);
    // And it counts down the full added minute to expiry.
    advance(60_500);
    expect(root.querySelector('.done-label')?.textContent?.trim()).toBe('Готово!');
    expect(sound.playTimerChime).toHaveBeenCalledTimes(1);
  });

  it('Space pauses and resumes; Esc is left to the dialog', () => {
    create({ durationSec: 60, showDigits: true });
    const down = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
    document.body.dispatchEvent(down);
    fixture.detectChanges();
    expect(down.defaultPrevented).toBe(true);
    expect(root.textContent).toContain('Продовжити');
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    fixture.detectChanges();
    expect(root.textContent).toContain('Пауза');
    // A held key does not flicker between states.
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', repeat: true }));
    fixture.detectChanges();
    expect(root.textContent).toContain('Пауза');
  });

  it('leaves Space to a focused control', () => {
    create({ durationSec: 60 });
    const digits = button(/Цифри/);
    const down = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
    digits.dispatchEvent(down);
    fixture.detectChanges();
    expect(down.defaultPrevented).toBe(false);
    expect(root.textContent).toContain('Пауза');
  });

  it('sound button toggles the shared chime setting and stops active chimes when muted', () => {
    create();
    button(/Звук/).click();
    expect(sound.toggle).toHaveBeenCalledTimes(1);
    expect(sound.unlock).toHaveBeenCalledTimes(1);

    sound.toggle.mockImplementationOnce(() => sound.enabled.set(false));
    button(/Звук/).click();
    expect(sound.stopAll).toHaveBeenCalledTimes(1);
  });

  it('reacts to reduced motion and never animates the disc', () => {
    const query = {
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };
    const spy = vi.spyOn(window, 'matchMedia').mockReturnValue(query as unknown as MediaQueryList);
    create();
    expect(root.classList.contains('is-reduced-motion')).toBe(true);
    spy.mockRestore();
  });

  it('finishes cleanly if pause is clicked right after expiry before the next tick', () => {
    create({ durationSec: 10 });
    vi.setSystemTime(Date.now() + 15_000);
    button(/Пауза/).click();
    fixture.detectChanges();
    expect(root.querySelector('.done-label')?.textContent?.trim()).toBe('Готово!');
    expect(sound.playTimerChime).toHaveBeenCalledTimes(1);
  });

  it('stops ticking, stops chimes and frees the wake lock when destroyed', () => {
    create();
    const running = vi.getTimerCount();
    fixture.destroy();
    expect(sound.stopAll).toHaveBeenCalled();
    expect(wakeLock.release).toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(running - 1);
  });

  describe('after a reload', () => {
    /** What the page had stored when it went away, `awayMs` ago. */
    function reload(awayMs: number): void {
      const saved = changes.at(-1)!;
      fixture.destroy();
      vi.clearAllMocks();
      vi.advanceTimersByTime(awayMs);
      create({ durationSec: 120 }, saved);
    }

    it('goes on from the real end time, with added minutes and digits', () => {
      create({ durationSec: 120 });
      button(/Цифри/).click();
      advance(6_000);
      button(/\+1 хв/).click();
      fixture.detectChanges();
      reload(4_000);
      expect(root.querySelector('.digits')?.textContent?.trim()).toBe('02:50');
      expect(wakeLock.acquire).toHaveBeenCalledTimes(1);
      advance(10_000);
      expect(root.querySelector('.digits')?.textContent?.trim()).toBe('02:40');
    });

    it('stores changes, not ticks', () => {
      create({ durationSec: 120 });
      expect(changes).toHaveLength(1);
      advance(10_000);
      expect(changes).toHaveLength(1);
    });

    it('keeps a paused timer paused', () => {
      create({ durationSec: 120, showDigits: true });
      advance(20_000);
      button(/Пауза/).click();
      fixture.detectChanges();
      reload(600_000);
      expect(root.querySelector('.paused-badge')).toBeTruthy();
      expect(root.querySelector('.digits')?.textContent?.trim()).toBe('01:40');
      expect(wakeLock.acquire).not.toHaveBeenCalled();
    });

    it('shows a timer that ended meanwhile as done, without a sound', () => {
      create({ durationSec: 120 });
      reload(300_000);
      expect(root.textContent).toContain('Готово!');
      expect(status()).toBe('Час вийшов. Готово!');
      document.dispatchEvent(new Event('pointerup'));
      advance(5_000);
      expect(sound.playTimerChime).not.toHaveBeenCalled();
    });

    it('chimes on time after a touch, and stays silent when nothing may play yet', () => {
      create({ durationSec: 120 });
      reload(60_000);
      advance(61_000);
      expect(root.textContent).toContain('Готово!');
      expect(sound.playTimerChime).not.toHaveBeenCalled();

      fixture.destroy();
      create({ durationSec: 120 });
      reload(60_000);
      document.dispatchEvent(new Event('pointerup'));
      expect(sound.unlock).toHaveBeenCalled();
      advance(61_000);
      expect(sound.playTimerChime).toHaveBeenCalledTimes(1);
    });
  });

  it('gives a child no controls: Space does not pause either', () => {
    create({ durationSec: 60 });
    fixture.componentRef.setInput('child', true);
    fixture.detectChanges();
    expect(root.querySelector('button')).toBeNull();
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    advance(1000);
    expect(root.querySelector('.paused-badge')).toBeNull();
    // The session decides about the way back; without one there is none at the end either.
    advance(60_000);
    expect(root.querySelector('button')).toBeNull();
  });
});
