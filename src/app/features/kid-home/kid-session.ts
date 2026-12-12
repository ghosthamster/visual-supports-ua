import { inject, Injectable, signal } from '@angular/core';
import {
  type ActivatedRouteSnapshot,
  type CanActivateFn,
  type CanMatchFn,
  RedirectCommand,
  Router,
  type UrlSegment,
} from '@angular/router';

export const KID_SESSION_STORAGE_KEY = 'vs-ua-kid-session';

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

function readStoredSession(storage: Pick<Storage, 'getItem'> | null): boolean {
  if (!storage) return false;
  try {
    return storage.getItem(KID_SESSION_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

/**
 * Tracks whether the current browser tab is locked in an active child session (`/kid`).
 * Persists opportunistically to `sessionStorage` so reload keeps the child locked in,
 * with an in-memory fallback when storage is unavailable or blocked.
 */
@Injectable({ providedIn: 'root' })
export class KidSession {
  private readonly _active = signal<boolean>(readStoredSession(safeSessionStorage()));
  readonly active = this._active.asReadonly();

  start(): void {
    this._active.set(true);
    try {
      safeSessionStorage()?.setItem(KID_SESSION_STORAGE_KEY, '1');
    } catch {
      // Private mode or blocked sessionStorage: keep session active in memory.
    }
  }

  end(): void {
    this._active.set(false);
    try {
      safeSessionStorage()?.removeItem(KID_SESSION_STORAGE_KEY);
    } catch {
      // Ignore blocked storage; in-memory state is already cleared.
    }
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
 * `?from=kid` when `kidRequireFrom: true`) and redirects every other destination to `/kid`.
 */
export const kidSessionGuard: CanActivateFn = (_route, state) => {
  const session = inject(KidSession);
  if (!session.active()) return true;
  if (isKidAllowedRoute(state.root)) return true;
  const router = inject(Router);
  return new RedirectCommand(router.createUrlTree(['/kid']), { replaceUrl: true });
};
