import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '../../app.routes';
import { isKidShellRoute, KID_SESSION_STORAGE_KEY, KidSession } from './kid-session';

describe('KidSession and kidSessionGuard', () => {
  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
  });

  afterEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    vi.restoreAllMocks();
  });

  describe('KidSession lifecycle', () => {
    it('starts inactive, persists start() to sessionStorage, survives reload, and clears on end()', () => {
      TestBed.configureTestingModule({});
      const session = TestBed.inject(KidSession);

      expect(session.active()).toBe(false);
      expect(sessionStorage.getItem(KID_SESSION_STORAGE_KEY)).toBeNull();

      session.start();
      expect(session.active()).toBe(true);
      expect(sessionStorage.getItem(KID_SESSION_STORAGE_KEY)).toBe('1');

      // Simulate a reload in the same tab with a fresh injector reading sessionStorage.
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({});
      const reloaded = TestBed.inject(KidSession);
      expect(reloaded.active()).toBe(true);

      reloaded.end();
      expect(reloaded.active()).toBe(false);
      expect(sessionStorage.getItem(KID_SESSION_STORAGE_KEY)).toBeNull();
    });

    it('syncFromStorage() follows the tab flag in both directions', () => {
      TestBed.configureTestingModule({});
      const session = TestBed.inject(KidSession);
      expect(session.active()).toBe(false);

      // A later document of the tab started a session; this stale instance catches up.
      sessionStorage.setItem(KID_SESSION_STORAGE_KEY, '1');
      session.syncFromStorage();
      expect(session.active()).toBe(true);

      // An adult ended it elsewhere.
      sessionStorage.removeItem(KID_SESSION_STORAGE_KEY);
      session.syncFromStorage();
      expect(session.active()).toBe(false);
    });

    it('syncFromStorage() keeps the in-memory session when storage cannot be written or read', () => {
      TestBed.configureTestingModule({});
      const session = TestBed.inject(KidSession);
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('blocked');
      });
      session.start();
      session.syncFromStorage();
      expect(session.active()).toBe(true);
    });

    it('falls back to in-memory state when sessionStorage throws', () => {
      vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
        throw new Error('blocked');
      });
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('blocked');
      });
      vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
        throw new Error('blocked');
      });

      TestBed.configureTestingModule({});
      const session = TestBed.inject(KidSession);

      expect(session.active()).toBe(false);
      expect(() => session.start()).not.toThrow();
      expect(session.active()).toBe(true);
      expect(() => session.end()).not.toThrow();
      expect(session.active()).toBe(false);
    });
  });

  describe('router guard allowlist and redirects', () => {
    beforeEach(() => {
      HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
        this.open = true;
      };
      HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
        this.open = false;
      };
    });

    async function setupRouter(): Promise<{
      router: Router;
      session: KidSession;
      harness: RouterTestingHarness;
    }> {
      TestBed.configureTestingModule({
        providers: [provideRouter(routes)],
      });
      const harness = await RouterTestingHarness.create();
      return {
        router: TestBed.inject(Router),
        session: TestBed.inject(KidSession),
        harness,
      };
    }

    it('allows adult routes and handles invalid URLs normally when no session is active', async () => {
      const { router, session } = await setupRouter();
      expect(session.active()).toBe(false);

      await router.navigateByUrl('/settings');
      expect(router.url).toBe('/settings');
      expect(isKidShellRoute(router.routerState.snapshot.root, session.active())).toBe(false);

      await router.navigateByUrl('/kid/setup');
      expect(router.url).toBe('/kid/setup');
      expect(isKidShellRoute(router.routerState.snapshot.root, session.active())).toBe(false);

      await router.navigateByUrl('/timer?from=kid&duration=120');
      expect(router.url).toBe('/timer?from=kid&duration=120');
      expect(session.active()).toBe(false);
      expect(isKidShellRoute(router.routerState.snapshot.root, session.active())).toBe(false);

      await router.navigateByUrl('/kid/bad?from=kid');
      expect(router.url.split('?')[0]).toBe('/');
      expect(session.active()).toBe(false);
      expect(isKidShellRoute(router.routerState.snapshot.root, session.active())).toBe(false);

      await router.navigateByUrl('/kid;foo=1');
      expect(router.url).toBe('/');
      expect(session.active()).toBe(false);
      expect(isKidShellRoute(router.routerState.snapshot.root, session.active())).toBe(false);
    });

    it('allows only child destinations during an active session and redirects everything else to /kid', async () => {
      const { router, session } = await setupRouter();
      session.start();

      // Allowed destinations
      for (const allowed of [
        '/kid',
        '/board/b1/show?from=kid',
        '/stories/s1/read?from=kid',
        '/talk/t1/show?from=kid',
        '/timer?from=kid&duration=180',
      ]) {
        await router.navigateByUrl(allowed);
        expect(router.url).toBe(allowed);
        expect(isKidShellRoute(router.routerState.snapshot.root, session.active())).toBe(true);
      }

      // Disallowed adult routes, missing ?from=kid, and invalid/matrix URLs redirect to /kid
      for (const blocked of [
        '/',
        '/settings',
        '/kid/setup',
        '/board/b1/edit',
        '/board/b1/show',
        '/stories/s1/edit',
        '/stories/s1/read',
        '/talk/t1',
        '/talk/t1/show',
        '/timer',
        '/kid/bad?from=kid',
        '/kid;foo=1',
        '/timer;foo=1?from=kid',
      ]) {
        await router.navigateByUrl(blocked);
        expect(router.url, `expected ${blocked} to redirect to /kid`).toBe('/kid');
      }

      // Query-param-only removal from an allowed child route also redirects to /kid
      await router.navigateByUrl('/timer?from=kid&duration=120');
      expect(router.url).toBe('/timer?from=kid&duration=120');
      await router.navigateByUrl('/timer');
      expect(router.url).toBe('/kid');

      await router.navigateByUrl('/board/b1/show?from=kid');
      expect(router.url).toBe('/board/b1/show?from=kid');
      await router.navigateByUrl('/board/b1/show');
      expect(router.url).toBe('/kid');

      await router.navigateByUrl('/stories/s1/read?from=kid');
      expect(router.url).toBe('/stories/s1/read?from=kid');
      await router.navigateByUrl('/stories/s1/read');
      expect(router.url).toBe('/kid');

      await router.navigateByUrl('/talk/t1/show?from=kid');
      expect(router.url).toBe('/talk/t1/show?from=kid');
      await router.navigateByUrl('/talk/t1/show');
      expect(router.url).toBe('/kid');

      // The guard re-reads the tab flag, so a session started in another document still locks.
      session.end();
      sessionStorage.setItem(KID_SESSION_STORAGE_KEY, '1');
      await router.navigateByUrl('/settings');
      expect(router.url).toBe('/kid');
      expect(session.active()).toBe(true);

      // Ending the session unlocks adult routes again
      session.end();
      await router.navigateByUrl('/kid/setup');
      expect(router.url).toBe('/kid/setup');
    });
  });
});
