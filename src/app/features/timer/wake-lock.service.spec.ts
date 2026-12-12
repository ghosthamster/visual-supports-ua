import { DOCUMENT } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ScreenWakeLock } from './wake-lock.service';

function fakeSentinel() {
  const listeners = new Map<string, () => void>();
  return {
    release: vi.fn(async () => listeners.get('release')?.()),
    addEventListener: vi.fn((type: string, cb: () => void) => listeners.set(type, cb)),
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('ScreenWakeLock', () => {
  const original = Object.getOwnPropertyDescriptor(navigator, 'wakeLock');

  function setWakeLock(value: unknown): void {
    Object.defineProperty(navigator, 'wakeLock', { configurable: true, value });
  }

  afterEach(() => {
    if (original) Object.defineProperty(navigator, 'wakeLock', original);
    else delete (navigator as unknown as Record<string, unknown>)['wakeLock'];
    vi.restoreAllMocks();
  });

  beforeEach(() => TestBed.configureTestingModule({}));

  it('detects when the API is missing and does nothing', async () => {
    delete (navigator as unknown as Record<string, unknown>)['wakeLock'];
    const lock = TestBed.inject(ScreenWakeLock);
    expect(lock.isSupported()).toBe(false);
    expect(await lock.acquire()).toBe(false);
    expect(lock.held).toBe(false);
    await expect(lock.release()).resolves.toBeUndefined();
  });

  it('detects the API when present', () => {
    setWakeLock({ request: vi.fn() });
    expect(TestBed.inject(ScreenWakeLock).isSupported()).toBe(true);
  });

  it('requests a screen lock and releases it', async () => {
    const sentinel = fakeSentinel();
    const request = vi.fn(async () => sentinel);
    setWakeLock({ request });
    const lock = TestBed.inject(ScreenWakeLock);
    expect(await lock.acquire()).toBe(true);
    expect(request).toHaveBeenCalledWith('screen');
    expect(lock.held).toBe(true);
    // Asking again while held does not stack requests.
    await lock.acquire();
    expect(request).toHaveBeenCalledTimes(1);
    await lock.release();
    expect(sentinel.release).toHaveBeenCalledTimes(1);
    expect(lock.held).toBe(false);
  });

  it('swallows a refused request', async () => {
    setWakeLock({
      request: vi.fn(async () => {
        throw new DOMException('battery saver', 'NotAllowedError');
      }),
    });
    const lock = TestBed.inject(ScreenWakeLock);
    expect(await lock.acquire()).toBe(false);
    expect(lock.held).toBe(false);
  });

  it('takes the lock again when the tab becomes visible after the browser dropped it', async () => {
    const first = fakeSentinel();
    const second = fakeSentinel();
    const request = vi.fn().mockResolvedValueOnce(first).mockResolvedValueOnce(second);
    setWakeLock({ request });
    const doc = TestBed.inject(DOCUMENT);
    const lock = TestBed.inject(ScreenWakeLock);
    await lock.acquire();
    // The browser releases the lock when the tab is hidden.
    first.release();
    expect(lock.held).toBe(false);
    doc.dispatchEvent(new Event('visibilitychange'));
    await Promise.resolve();
    await Promise.resolve();
    expect(request).toHaveBeenCalledTimes(2);
    expect(lock.held).toBe(true);
    // After release() the listener is gone: no more requests.
    await lock.release();
    doc.dispatchEvent(new Event('visibilitychange'));
    await Promise.resolve();
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('releases the superseded sentinel when start/pause/resume races before the first request resolves (first resolves first)', async () => {
    const first = fakeSentinel();
    const second = fakeSentinel();
    const d1 = deferred<typeof first>();
    const d2 = deferred<typeof second>();
    const request = vi.fn().mockReturnValueOnce(d1.promise).mockReturnValueOnce(d2.promise);
    setWakeLock({ request });
    const lock = TestBed.inject(ScreenWakeLock);

    const p1 = lock.acquire();
    await lock.release();
    const p2 = lock.acquire();

    d1.resolve(first);
    expect(await p1).toBe(false);
    expect(first.release).toHaveBeenCalledTimes(1);
    expect(lock.held).toBe(false);

    d2.resolve(second);
    expect(await p2).toBe(true);
    expect(second.release).not.toHaveBeenCalled();
    expect(lock.held).toBe(true);

    await lock.release();
    expect(second.release).toHaveBeenCalledTimes(1);
    expect(lock.held).toBe(false);
  });

  it('releases the superseded sentinel when the newer request resolves first', async () => {
    const first = fakeSentinel();
    const second = fakeSentinel();
    const d1 = deferred<typeof first>();
    const d2 = deferred<typeof second>();
    const request = vi.fn().mockReturnValueOnce(d1.promise).mockReturnValueOnce(d2.promise);
    setWakeLock({ request });
    const lock = TestBed.inject(ScreenWakeLock);

    const p1 = lock.acquire();
    await lock.release();
    const p2 = lock.acquire();

    d2.resolve(second);
    expect(await p2).toBe(true);
    expect(lock.held).toBe(true);

    d1.resolve(first);
    expect(await p1).toBe(false);
    expect(first.release).toHaveBeenCalledTimes(1);
    expect(second.release).not.toHaveBeenCalled();
    expect(lock.held).toBe(true);

    await lock.release();
    expect(second.release).toHaveBeenCalledTimes(1);
    expect(lock.held).toBe(false);
  });
});
