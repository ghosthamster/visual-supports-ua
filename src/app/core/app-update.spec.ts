import { TestBed } from '@angular/core/testing';
import { SwUpdate, UnrecoverableStateEvent, VersionEvent } from '@angular/service-worker';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppUpdate, RELOAD_PAGE } from './app-update';

describe('AppUpdate', () => {
  let versionUpdates: Subject<VersionEvent>;
  let unrecoverable: Subject<UnrecoverableStateEvent>;
  let activateUpdate: ReturnType<typeof vi.fn>;
  let reload: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    versionUpdates = new Subject<VersionEvent>();
    unrecoverable = new Subject<UnrecoverableStateEvent>();
    activateUpdate = vi.fn().mockResolvedValue(true);
    reload = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        { provide: SwUpdate, useValue: { versionUpdates, unrecoverable, activateUpdate } },
        { provide: RELOAD_PAGE, useValue: reload },
      ],
    });
  });

  afterEach(() => vi.restoreAllMocks());

  function create() {
    const fixture = TestBed.createComponent(AppUpdate);
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  const readyEvent = {
    type: 'VERSION_READY',
    currentVersion: { hash: 'a' },
    latestVersion: { hash: 'b' },
  } as VersionEvent;

  describe('update checks', () => {
    let checkForUpdate: ReturnType<typeof vi.fn>;

    beforeEach(() => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-01-01T09:00:00Z'));
      checkForUpdate = vi.fn().mockResolvedValue(false);
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          {
            provide: SwUpdate,
            useValue: {
              isEnabled: true,
              versionUpdates,
              unrecoverable,
              activateUpdate,
              checkForUpdate,
            },
          },
          { provide: RELOAD_PAGE, useValue: reload },
        ],
      });
    });

    afterEach(() => vi.useRealTimers());

    it('checks every six hours while the app stays open', () => {
      const { fixture } = create();
      vi.advanceTimersByTime(5 * 60 * 60 * 1000);
      expect(checkForUpdate).not.toHaveBeenCalled();
      vi.advanceTimersByTime(60 * 60 * 1000);
      expect(checkForUpdate).toHaveBeenCalledTimes(1);
      // The checks belong to the app-wide service, so they keep running while the banner is
      // unmounted (child session) and stop only with the app itself.
      fixture.destroy();
      vi.advanceTimersByTime(6 * 60 * 60 * 1000);
      expect(checkForUpdate).toHaveBeenCalledTimes(2);
      TestBed.resetTestingModule();
      vi.advanceTimersByTime(12 * 60 * 60 * 1000);
      expect(checkForUpdate).toHaveBeenCalledTimes(2);
    });

    it('skips the six-hour tick when a check just ran', () => {
      create();
      vi.advanceTimersByTime(5 * 60 * 60 * 1000 + 50 * 60 * 1000);
      document.dispatchEvent(new Event('visibilitychange'));
      expect(checkForUpdate).toHaveBeenCalledTimes(1);
      // The six-hour tick lands ten minutes after the visibility check: inside the throttle.
      vi.advanceTimersByTime(10 * 60 * 1000);
      expect(checkForUpdate).toHaveBeenCalledTimes(1);
    });

    it('checks when the tab comes back after a while, but not in quick succession', () => {
      create();
      document.dispatchEvent(new Event('visibilitychange'));
      expect(checkForUpdate).not.toHaveBeenCalled();
      vi.advanceTimersByTime(20 * 60 * 1000);
      document.dispatchEvent(new Event('visibilitychange'));
      document.dispatchEvent(new Event('visibilitychange'));
      expect(checkForUpdate).toHaveBeenCalledTimes(1);
    });

    it('checks when the connection returns', () => {
      create();
      vi.advanceTimersByTime(20 * 60 * 1000);
      window.dispatchEvent(new Event('offline'));
      window.dispatchEvent(new Event('online'));
      expect(checkForUpdate).toHaveBeenCalledTimes(1);
    });

    it('survives a failed check', async () => {
      checkForUpdate.mockRejectedValue(new Error('offline'));
      create();
      vi.advanceTimersByTime(6 * 60 * 60 * 1000);
      await vi.advanceTimersByTimeAsync(0);
      expect(checkForUpdate).toHaveBeenCalledTimes(1);
    });
  });

  it('shows no banner until a new version is ready', async () => {
    const { fixture, el } = create();
    expect(el.querySelector('.update-banner')).toBeNull();

    versionUpdates.next({ type: 'VERSION_DETECTED', version: { hash: 'b' } });
    await fixture.whenStable();
    expect(el.querySelector('.update-banner')).toBeNull();
  });

  it('shows the banner on VERSION_READY and activates then reloads on click', async () => {
    const { fixture, el } = create();

    versionUpdates.next(readyEvent);
    fixture.detectChanges();

    const banner = el.querySelector('.update-banner');
    expect(banner?.textContent).toContain('Доступна нова версія');
    const button = el.querySelector<HTMLButtonElement>('.update-button');
    expect(button?.textContent?.trim()).toBe('Оновити');

    button?.click();
    await fixture.whenStable();

    expect(activateUpdate).toHaveBeenCalledTimes(1);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('still reloads when activation fails', async () => {
    activateUpdate.mockRejectedValue(new Error('no worker'));
    const { fixture, el } = create();
    versionUpdates.next(readyEvent);
    fixture.detectChanges();

    el.querySelector<HTMLButtonElement>('.update-button')?.click();
    await fixture.whenStable();

    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('toggles the offline chip with online/offline events', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    const { fixture, el } = create();
    expect(el.querySelector('.offline-chip')).toBeNull();

    window.dispatchEvent(new Event('offline'));
    fixture.detectChanges();
    expect(el.querySelector('.offline-chip')?.textContent).toContain('Без інтернету');

    window.dispatchEvent(new Event('online'));
    fixture.detectChanges();
    expect(el.querySelector('.offline-chip')).toBeNull();
  });

  it('starts with the chip visible when the browser is already offline', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const { el } = create();
    expect(el.querySelector('.offline-chip')).not.toBeNull();
  });

  it('lets the user dismiss the update banner and shows it again for a newer version', () => {
    const { fixture, el } = create();
    versionUpdates.next(readyEvent);
    fixture.detectChanges();
    expect(el.querySelector('.update-banner')).not.toBeNull();

    const later = [...el.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent?.trim() === 'Пізніше',
    );
    later?.click();
    fixture.detectChanges();
    expect(el.querySelector('.update-banner')).toBeNull();
    expect(activateUpdate).not.toHaveBeenCalled();

    versionUpdates.next(readyEvent);
    fixture.detectChanges();
    expect(el.querySelector('.update-banner')).not.toBeNull();
  });

  it('asks for a reload when the worker is in an unrecoverable state', () => {
    const { fixture, el } = create();
    unrecoverable.next({ type: 'UNRECOVERABLE_STATE', reason: 'hash mismatch' });
    fixture.detectChanges();

    const banner = el.querySelector('.update-banner');
    expect(banner?.textContent).toContain('Потрібно перезавантажити застосунок');
    const button = el.querySelector<HTMLButtonElement>('.update-button');
    expect(button?.textContent?.trim()).toBe('Перезавантажити');
    expect(el.textContent).not.toContain('Пізніше');

    button?.click();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(activateUpdate).not.toHaveBeenCalled();
  });

  it('preserves updateReady and unrecoverable state across component destroy/recreate', () => {
    const first = create();
    first.fixture.destroy();

    // Update arrives while the banner component is unmounted (e.g. during a kid session).
    versionUpdates.next(readyEvent);

    const second = create();
    expect(second.el.querySelector('.update-banner')?.textContent).toContain(
      'Доступна нова версія',
    );

    second.fixture.destroy();
    unrecoverable.next({ type: 'UNRECOVERABLE_STATE', reason: 'hash mismatch' });

    const third = create();
    expect(third.el.querySelector('.update-banner')?.textContent).toContain(
      'Потрібно перезавантажити застосунок',
    );
  });

  it('works without a service worker provider', () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    const { el } = create();
    expect(el.querySelector('.update-banner')).toBeNull();
  });
});
