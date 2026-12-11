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
    expect(el.querySelector('.offline-chip')?.textContent).toContain('Офлайн');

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

  it('works without a service worker provider', () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    const { el } = create();
    expect(el.querySelector('.update-banner')).toBeNull();
  });
});
