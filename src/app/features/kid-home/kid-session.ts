import { APP_LOCAL_STORAGE_KEYS, APP_SESSION_STORAGE_KEYS } from '../../core/app-storage';
import { INSTALLED_APP } from '../../core/installed-app';
import { inject, Injectable, signal } from '@angular/core';
import {
  type ActivatedRouteSnapshot,
  type CanActivateFn,
  type CanMatchFn,
  type ParamMap,
  type Params,
  RedirectCommand,
  Router,
  type UrlSegment,
} from '@angular/router';

export const KID_SESSION_STORAGE_KEY = APP_SESSION_STORAGE_KEYS.kidSession;
export const KID_SESSION_INSTALLED_KEY = APP_LOCAL_STORAGE_KEYS.kidSessionInstalled;
/** Whose screen the teacher chose last; `KidHomeStore` writes it. */
export const KID_HOME_CHILD_KEY = APP_LOCAL_STORAGE_KEYS.kidHomeChild;

/** `/kid?group=shelter` shows the shelter pack's items instead of the chosen tiles. */
export const KID_GROUP_PARAM = 'group';
export const KID_SHELTER_GROUP = 'shelter';

/** Query for returning to `/kid` from an item: back to the group it was opened from, if any. */
export function kidReturnQuery(params: ParamMap): Params {
  return params.get(KID_GROUP_PARAM) === KID_SHELTER_GROUP
    ? { [KID_GROUP_PARAM]: KID_SHELTER_GROUP }
    : {};
}

/**
 * Navigation state of an opened tile: whose screen it was on. The entry stays in the browser's
 * history, so Forward in a later session could open an item of another child.
 */
export const KID_TILE_CHILD_STATE = 'kidTileChild';

export interface KidRouteData {
  readonly kidAllowed?: boolean;
  readonly kidRequireFrom?: boolean;
}

function safeSessionStorage(): Storage | null {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage;
  } catch {
    return null;
  }
}

function safeLocalStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/** A stored session is `1`, or `1:<profile id>` when it shows the screen of one child. */
const storedSession = (child: string): string => (child ? `1:${child}` : '1');

/** Whose session was stored (empty: the common screen), or `undefined` when there is none. */
function childOf(stored: string | null | undefined): string | undefined {
  if (stored === '1') return '';
  return stored?.startsWith('1:') ? stored.slice(2) : undefined;
}

/** The stored session, `null` when storage is missing or blocked. */
function readStoredSession(
  storage: Pick<Storage, 'getItem'> | null,
): { child: string | undefined } | null {
  if (!storage) return null;
  try {
    return { child: childOf(storage.getItem(KID_SESSION_STORAGE_KEY)) };
  } catch {
    return null;
  }
}

/**
 * Tracks whether the current browser tab is locked in an active child session (`/kid`).
 * Persists opportunistically to `sessionStorage` so reload keeps the child locked in,
 * with an in-memory fallback when storage is unavailable or blocked.
 *
 * `sessionStorage` is the source of truth shared by every document the tab has shown. A page
 * restored from the back/forward cache keeps its old in-memory signal, so call
 * {@link syncFromStorage} whenever a page may have been resurrected (see `KidLock`).
 *
 * The installed app also keeps the session in `localStorage`: the system may close the app at any
 * moment, which empties `sessionStorage`, and its icon must then open the child screen again, not
 * the adult pages. Ordinary browser tabs neither write nor read that copy.
 */
@Injectable({ providedIn: 'root' })
export class KidSession {
  private readonly stored = readStoredSession(safeSessionStorage())?.child;
  private readonly _active = signal(this.stored !== undefined);
  private readonly _child = signal(this.stored ?? '');
  /** Set once a write failed: storage cannot be trusted, so memory stays authoritative. */
  private memoryOnly = false;
  readonly active = this._active.asReadonly();
  /**
   * Whose screen the session shows: a profile id, empty for the common one. It stays after
   * {@link end}, so that the tiles do not change under the adult who is leaving.
   */
  readonly child = this._child.asReadonly();
  private readonly installed = inject(INSTALLED_APP);

  constructor() {
    // A cold start of the installed app. It becomes this window's own session at once, so
    // the guard and KidLock treat it like any other, whatever address was opened.
    const left = this._active() || !this.installed ? undefined : this.leftInSession();
    if (left !== undefined) this.start(left);
  }

  /**
   * `child` is whose screen it is. Without it (the page itself, an address, a reload) a running
   * session stays as it is, and a new one takes the screen the teacher chose last.
   */
  start(child?: string): void {
    this._child.set(child ?? (this._active() ? this._child() : this.lastChosen()));
    this._active.set(true);
    this.keepForRelaunch(true);
    try {
      safeSessionStorage()?.setItem(KID_SESSION_STORAGE_KEY, storedSession(this._child()));
    } catch {
      // Private mode or blocked sessionStorage: keep session active in memory.
      this.memoryOnly = true;
    }
  }

  end(): void {
    this._active.set(false);
    // A browser tab may share this storage with the installed app, whose session is not its own.
    if (this.installed) this.keepForRelaunch(false);
    try {
      safeSessionStorage()?.removeItem(KID_SESSION_STORAGE_KEY);
    } catch {
      // Ignore blocked storage; in-memory state is already cleared.
      this.memoryOnly = true;
    }
  }

  /**
   * Whether a relaunch of the installed app should open the child screen again. The child screen
   * says no while it has nothing to show, so an adult is not met by an empty locked screen.
   */
  keepForRelaunch(keep: boolean): void {
    try {
      if (!keep) safeLocalStorage()?.removeItem(KID_SESSION_INSTALLED_KEY);
      else if (this.installed && this._active()) {
        safeLocalStorage()?.setItem(KID_SESSION_INSTALLED_KEY, storedSession(this._child()));
      }
    } catch {
      // Blocked or full storage: the lock then lasts as long as the window does.
    }
  }

  private leftInSession(): string | undefined {
    try {
      return childOf(safeLocalStorage()?.getItem(KID_SESSION_INSTALLED_KEY));
    } catch {
      return undefined;
    }
  }

  private lastChosen(): string {
    try {
      return safeLocalStorage()?.getItem(KID_HOME_CHILD_KEY) ?? '';
    } catch {
      return '';
    }
  }

  /**
   * Re-reads the tab's `sessionStorage` flag. A document restored from the back/forward cache
   * (or any stale instance) may disagree with the tab: the child may have started a session in
   * a later document, or an adult may have ended it. No-op while storage is unusable.
   */
  syncFromStorage(): void {
    if (this.memoryOnly) return;
    const stored = readStoredSession(safeSessionStorage());
    if (stored === null) return;
    if (stored.child !== undefined) this._child.set(stored.child);
    this._active.set(stored.child !== undefined);
  }
}

export function deepestRoute(root: ActivatedRouteSnapshot): ActivatedRouteSnapshot {
  let current = root;
  while (current.firstChild) {
    current = current.firstChild;
  }
  return current;
}

export function hasRouteMatrixParams(root: ActivatedRouteSnapshot): boolean {
  let current: ActivatedRouteSnapshot | null = root;
  while (current) {
    for (const segment of current.url) {
      if (Object.keys(segment.parameters).length > 0) return true;
    }
    current = current.firstChild;
  }
  return false;
}

/**
 * Returns true only when the parsed Angular route tree targets an allowed child destination
 * (with no matrix parameters, and with `?from=kid` whenever required by the route's data).
 */
export function isKidAllowedRoute(root: ActivatedRouteSnapshot): boolean {
  if (hasRouteMatrixParams(root)) return false;
  const leaf = deepestRoute(root);
  const data = leaf.data as KidRouteData;
  if (!data.kidAllowed) return false;
  if (data.kidRequireFrom) {
    return root.queryParamMap.get('from') === 'kid';
  }
  return true;
}

/**
 * Determines whether the app shell (header, nav, footer, update banner) should be hidden
 * based on both an active child session and Angular's parsed route data.
 */
export function isKidShellRoute(root: ActivatedRouteSnapshot, sessionActive: boolean): boolean {
  return sessionActive && isKidAllowedRoute(root);
}

/**
 * Rejects URLs with matrix parameters (e.g. `/kid;foo=1`) so they fall through to the wildcard
 * route and behave as invalid URLs (redirecting to `/kid` during a session, or `/` otherwise).
 */
export const noMatrixParamsMatch: CanMatchFn = (_route, segments: UrlSegment[]) =>
  !segments.some((segment) => Object.keys(segment.parameters).length > 0);

/**
 * While a child session is active, allows only routes marked `kidAllowed: true` (and with
 * `?from=kid` when `kidRequireFrom: true`) and redirects every other destination to `/kid`. So does
 * an item in the browser's history that was opened on another child's screen.
 */
export const kidSessionGuard: CanActivateFn = (_route, state) => {
  const session = inject(KidSession);
  session.syncFromStorage();
  if (!session.active()) return true;
  const router = inject(Router);
  const openedBy: unknown = router.currentNavigation()?.extras.state?.[KID_TILE_CHILD_STATE];
  const ofAnother = openedBy !== undefined && openedBy !== session.child();
  if (isKidAllowedRoute(state.root) && !ofAnother) return true;
  return new RedirectCommand(router.createUrlTree(['/kid']), { replaceUrl: true });
};
