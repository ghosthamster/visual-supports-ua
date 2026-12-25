import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ShowSoundService } from '../boards/show-sound.service';
import { CountRun } from './count-run';
import type { CountRunState } from './count-session';
import { HOLD_MS } from './hold-button';
import { DEFAULT_TIMER_SETTINGS } from './timer-settings';
import { ScreenWakeLock } from './wake-lock.service';

describe('CountRun', () => {
  let fixture: ComponentFixture<CountRun>;
  let root: HTMLElement;
  let last: CountRunState;
  const sound = {
    enabled: signal(true),
    toggle: vi.fn(),
    unlock: vi.fn(),
    playStepChime: vi.fn(),
    playTimerChime: vi.fn(),
    stopAll: vi.fn(),
  };
  const wakeLock = { acquire: vi.fn(async () => true), release: vi.fn(async () => undefined) };

  function create(resume: CountRunState | null = null): void {
    fixture = TestBed.createComponent(CountRun);
    fixture.componentInstance.runChange.subscribe((state) => (last = state));
    fixture.componentRef.setInput('settings', {
      ...DEFAULT_TIMER_SETTINGS,
      pieces: 3,
      then: { arasaacId: 7, label: 'обід' },
    });
    fixture.componentRef.setInput('resume', resume);
    fixture.detectChanges();
    root = fixture.nativeElement;
  }
  const button = (name: string) =>
    [...root.querySelectorAll('button')].find((one) => one.textContent!.trim().startsWith(name))!;
  const status = () => root.querySelector(':scope > [role="status"]')!.textContent!.trim();

  function hold(name: string, ms = HOLD_MS): void {
    button(name).dispatchEvent(new Event('pointerdown', { bubbles: true }));
    vi.advanceTimersByTime(ms);
    button(name).dispatchEvent(new Event('pointerup', { bubbles: true }));
    fixture.detectChanges();
  }

  beforeEach(() => {
    vi.useFakeTimers();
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

  it('counts down by holding, says it politely, and chimes only at the end', () => {
    create();
    expect(wakeLock.acquire).toHaveBeenCalledTimes(1);
    hold('Забрати', HOLD_MS - 50);
    expect(last.left).toBe(3);
    hold('Забрати');
    expect(status()).toBe('Лишилося: 2.');
    expect(last).toMatchObject({ pieces: 3, left: 2, canReturn: true });
    hold('Забрати');
    expect(sound.playTimerChime).not.toHaveBeenCalled();
    expect(wakeLock.release).not.toHaveBeenCalled();
    hold('Забрати');
    expect(status()).toBe('Готово! Тепер: обід.');
    expect(sound.playTimerChime).toHaveBeenCalledTimes(1);
    expect(wakeLock.release).toHaveBeenCalledTimes(1);
    hold('Забрати');
    expect(last.left).toBe(0);
    // The last one taken by mistake: the screen stays awake again.
    hold('Повернути');
    expect(last).toMatchObject({ left: 1, canReturn: false });
    expect(wakeLock.acquire).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['the page is turned', () => window.dispatchEvent(new Event('resize'))],
    ['the window loses the focus', () => window.dispatchEvent(new Event('blur'))],
    ['the page is hidden', () => document.dispatchEvent(new Event('visibilitychange'))],
    [
      'the finger slides off',
      () =>
        button('Забрати').dispatchEvent(
          new MouseEvent('pointermove', { bubbles: true, clientX: 0, clientY: -40 }),
        ),
    ],
  ])('gives up a hold when %s', (_name, happens) => {
    create();
    button('Забрати').dispatchEvent(new Event('pointerdown', { bubbles: true }));
    vi.advanceTimersByTime(HOLD_MS - 100);
    happens();
    vi.advanceTimersByTime(HOLD_MS);
    fixture.detectChanges();
    expect(last.left).toBe(3);
    hold('Забрати');
    expect(last.left).toBe(2);
  });

  it('a finger that only rolls a little still holds', () => {
    create();
    button('Забрати').dispatchEvent(new Event('pointerdown', { bubbles: true }));
    button('Забрати').dispatchEvent(
      new MouseEvent('pointermove', { bubbles: true, clientX: 5, clientY: -5 }),
    );
    vi.advanceTimersByTime(HOLD_MS);
    fixture.detectChanges();
    expect(last.left).toBe(2);
  });

  it('goes on after a reload; the first touch allows the sound again', () => {
    create({
      pieces: 5,
      left: 2,
      canReturn: false,
      sound: true,
      look: { color: 'red', then: null },
    });
    const shown = Array.from(root.querySelectorAll('.piece'), (one) => one.textContent!.trim());
    expect(shown).toEqual(['', '', '', '2', '1']);
    expect(sound.unlock).not.toHaveBeenCalled();
    document.dispatchEvent(new Event('pointerup'));
    document.dispatchEvent(new Event('pointerup'));
    expect(sound.unlock).toHaveBeenCalledTimes(1);
  });
});
