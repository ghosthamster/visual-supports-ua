import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '../../app.routes';
import { KidLock } from './kid-lock';
import { KID_SESSION_STORAGE_KEY, KidSession } from './kid-session';

describe('KidLock safety net', () => {
  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    TestBed.configureTestingModule({ providers: [provideRouter(routes)] });
  });

  afterEach(() => {
    sessionStorage.clear();
    localStorage.clear();
  });

  async function setup(): Promise<{ router: Router; session: KidSession; lock: KidLock }> {
    const router = TestBed.inject(Router);
    const session = TestBed.inject(KidSession);
    const lock = TestBed.inject(KidLock);
    lock.start();
    return { router, session, lock };
  }

  /** Redirects started from event handlers finish after the triggering call returns. */
  async function expectUrl(router: Router, url: string): Promise<void> {
    await vi.waitFor(() => expect(router.url).toBe(url), { timeout: 3000 });
  }

  it('does nothing without an active session', async () => {
    const { router, lock } = await setup();
    await router.navigateByUrl('/settings');
    expect(lock.enforce()).toBe(false);
    expect(router.url).toBe('/settings');
  });

  it('does nothing before the first navigation', async () => {
    const { session, lock } = await setup();
    session.start();
    expect(lock.enforce()).toBe(false);
  });

  it('redirects to /kid when a session starts while an adult page is resting', async () => {
    const { router, session, lock } = await setup();
    await router.navigateByUrl('/stories');
    expect(router.url).toBe('/stories');

    // The session starts elsewhere (a later document of the same tab); no navigation happens here.
    sessionStorage.setItem(KID_SESSION_STORAGE_KEY, '1');
    expect(session.active()).toBe(false);

    window.dispatchEvent(new Event('pageshow'));
    expect(session.active()).toBe(true);
    await expectUrl(router, '/kid');

    // Calling it again on an allowed route is a no-op.
    expect(lock.enforce()).toBe(false);
  });

  it('sends the child back to /kid when a URL cannot be matched during a session', async () => {
    const { router, session } = await setup();
    session.start();
    await router.navigateByUrl('/kid');
    await router.navigateByUrl('/kid(aux:settings)').catch(() => undefined);
    await expectUrl(router, '/kid');
  });

  it('re-checks when the tab becomes visible again', async () => {
    const { router, session } = await setup();
    await router.navigateByUrl('/settings');
    sessionStorage.setItem(KID_SESSION_STORAGE_KEY, '1');

    document.dispatchEvent(new Event('visibilitychange'));
    expect(session.active()).toBe(true);
    await expectUrl(router, '/kid');
  });

  it('redirects from NavigationEnd even when a route has no guard at all', async () => {
    // A route that forgot kidSessionGuard: the safety net still keeps the child out.
    TestBed.resetTestingModule();
    @Component({ template: '' })
    class Stub {}
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'kid', component: Stub, data: { kidAllowed: true } },
          { path: 'adult', component: Stub },
        ]),
      ],
    });
    const { router, session } = await setup();
    session.start();
    await router.navigateByUrl('/adult');
    await expectUrl(router, '/kid');
  });

  it('leaves child destinations alone', async () => {
    const { router, session, lock } = await setup();
    session.start();
    for (const allowed of ['/kid', '/timer?from=kid&duration=60', '/board/b1/show?from=kid']) {
      await router.navigateByUrl(allowed);
      expect(lock.enforce()).toBe(false);
      expect(router.url).toBe(allowed);
    }
  });

  it('lets a stale /kid page fall back to unlocked after an adult exit in another document', async () => {
    const { router, session } = await setup();
    session.start();
    await router.navigateByUrl('/kid');
    // The adult ended the session in a later document; the cached page is restored.
    sessionStorage.removeItem(KID_SESSION_STORAGE_KEY);
    window.dispatchEvent(new Event('pageshow'));
    expect(session.active()).toBe(false);
    await router.navigateByUrl('/settings');
    expect(router.url).toBe('/settings');
  });

  it('does not unlock when storage is unusable (in-memory session)', async () => {
    const { router, session } = await setup();
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = () => {
      throw new Error('blocked');
    };
    try {
      session.start();
    } finally {
      Storage.prototype.setItem = original;
    }
    expect(session.active()).toBe(true);
    window.dispatchEvent(new Event('pageshow'));
    expect(session.active()).toBe(true);
    await router.navigateByUrl('/kid');
    expect(router.url).toBe('/kid');
  });

  it('start() is idempotent', async () => {
    const { lock } = await setup();
    expect(() => lock.start()).not.toThrow();
  });
});
