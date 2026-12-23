import { DOCUMENT, inject, InjectionToken } from '@angular/core';

/** True when `win` shows the app opened from its icon, not a page in a browser tab. */
export function runsInstalled(win: Window | null | undefined): boolean {
  if (!win) return false;
  // iPhone and iPad: a page added to the home screen.
  if ((win.navigator as Navigator & { standalone?: boolean }).standalone === true) return true;
  if (typeof win.matchMedia !== 'function') return false;
  return ['standalone', 'fullscreen'].some(
    (mode) => win.matchMedia(`(display-mode: ${mode})`)?.matches === true,
  );
}

/**
 * Read once, when the app starts. A later answer would be wrong: an ordinary tab also reports
 * `fullscreen` while one of its elements fills the screen (the child screen does that).
 */
export const INSTALLED_APP = new InjectionToken<boolean>('INSTALLED_APP', {
  providedIn: 'root',
  factory: () => runsInstalled(inject(DOCUMENT).defaultView),
});
