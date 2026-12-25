import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '../../app.routes';
import { INSTALLED_APP, runsInstalled } from '../../core/installed-app';
import { KidLock } from './kid-lock';
import {
  isKidShellRoute,
  KID_HOME_CHILD_KEY,
  KID_SESSION_INSTALLED_KEY,
  KID_SESSION_STORAGE_KEY,
  KidSession,
} from './kid-session';
import { KID_HOME_STORAGE_KEY } from './kid-home-config';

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

  describe('relaunch of the installed app', () => {
    function launch(installed: boolean): KidSession {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [provideRouter(routes), { provide: INSTALLED_APP, useValue: installed }],
      });
      // The system closed the app: the window's own storage is gone.
      sessionStorage.clear();
      return TestBed.inject(KidSession);
    }

    it('is still locked after the system closed it, whatever address opens', async () => {
      launch(true).start();
      const relaunched = launch(true);
      expect(relaunched.active()).toBe(true);
      // The window's own flag is back too, so a resurrected page does not unlock itself.
      relaunched.syncFromStorage();
      expect(relaunched.active()).toBe(true);

      const harness = await RouterTestingHarness.create();
      const router = TestBed.inject(Router);
      for (const url of ['/', '/settings', '/shelter', '/kid/setup', '/board/b1/edit']) {
        await harness.navigateByUrl(url);
        expect(router.url, url).toBe('/kid');
      }
    });

    it('opens the adult pages after an adult exit', () => {
      launch(true).start();
      launch(true).end();
      expect(localStorage.getItem(KID_SESSION_INSTALLED_KEY)).toBeNull();
      expect(launch(true).active()).toBe(false);
    });

    it('opens the screen of the same child again, also when another was chosen since', () => {
      launch(true).start('anna');
      localStorage.setItem(KID_HOME_CHILD_KEY, 'ben');
      const relaunched = launch(true);
      expect(relaunched.active()).toBe(true);
      expect(relaunched.child()).toBe('anna');
      // The page itself starts the session again: whose it is stays.
      relaunched.start();
      expect(relaunched.child()).toBe('anna');
      expect(sessionStorage.getItem(KID_SESSION_STORAGE_KEY)).toBe('1:anna');
      relaunched.end();
      // Opened by its address: the screen chosen last.
      relaunched.start();
      expect(relaunched.child()).toBe('ben');
      relaunched.start('');
      expect(relaunched.child()).toBe('');
      expect(sessionStorage.getItem(KID_SESSION_STORAGE_KEY)).toBe('1');
      // A page from the back/forward cache learns whose session it is now.
      sessionStorage.setItem(KID_SESSION_STORAGE_KEY, '1:ben');
      relaunched.syncFromStorage();
      expect(relaunched.child()).toBe('ben');
    });

    it('leaves ordinary browser tabs as they were', () => {
      launch(false).start();
      expect(localStorage.getItem(KID_SESSION_INSTALLED_KEY)).toBeNull();
      expect(launch(false).active()).toBe(false);
      // A session of the installed app does not lock a tab of the same browser.
      launch(true).start();
      const tab = launch(false);
      expect(tab.active()).toBe(false);
      // Nor does an adult exit in the tab end the app's own session.
      tab.start();
      tab.end();
      expect(launch(true).active()).toBe(true);
    });

    it('forgets the session while the child screen has nothing to show', async () => {
      launch(true);
      let harness = await RouterTestingHarness.create();
      await harness.navigateByUrl('/kid');
      await vi.waitFor(() => expect(localStorage.getItem(KID_SESSION_INSTALLED_KEY)).toBeNull());
      expect(TestBed.inject(KidSession).active()).toBe(true);

      localStorage.setItem(KID_HOME_STORAGE_KEY, JSON.stringify({ tiles: [{ kind: 'games' }] }));
      launch(true);
      harness = await RouterTestingHarness.create();
      await harness.navigateByUrl('/kid');
      await vi.waitFor(() =>
        expect(harness.routeNativeElement?.querySelector('.kid-tile')).toBeTruthy(),
      );
      expect(localStorage.getItem(KID_SESSION_INSTALLED_KEY)).toBe('1');
    });

    it('does not reopen a child screen that could not be loaded', async () => {
      const session = launch(true);
      session.start();
      const router = TestBed.inject(Router);
      router.resetConfig([
        { path: 'kid', loadComponent: () => Promise.reject(new Error('chunk')) },
      ]);
      TestBed.inject(KidLock).start();
      await router.navigateByUrl('/kid').catch(() => undefined);
      expect(launch(true).active()).toBe(false);
    });

    it('recognises an installed app by its display mode or the iOS flag', () => {
      const win = (modes: string[], standalone?: boolean) =>
        ({
          navigator: { standalone },
          matchMedia: (query: string) => ({ matches: modes.some((mode) => query.includes(mode)) }),
        }) as unknown as Window;
      expect(runsInstalled(win(['standalone']))).toBe(true);
      // A browser window made full screen is still a browser window.
      expect(runsInstalled(win(['fullscreen']))).toBe(false);
      expect(runsInstalled(win([], true))).toBe(true);
      expect(runsInstalled(win(['browser'], false))).toBe(false);
      expect(runsInstalled(null)).toBe(false);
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
