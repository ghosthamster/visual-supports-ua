import { DOCUMENT, inject, InjectionToken } from '@angular/core';

/** True when `win` shows the app opened from its icon, not a page in a browser tab. */
export function runsInstalled(win: Window | null | undefined): boolean {
  if (!win) return false;
  // iPhone and iPad: a page added to the home screen.
  if ((win.navigator as Navigator & { standalone?: boolean }).standalone === true) return true;
  if (typeof win.matchMedia !== 'function') return false;
  // Not `fullscreen`: a browser window opened with F11 may report that too.
  return win.matchMedia('(display-mode: standalone)')?.matches === true;
}

/**
 * Read once, when the app starts: the answer cannot change while it runs, but the installed app
 * reports `fullscreen` instead while one of its elements fills the screen (the child screen does).
 */
export const INSTALLED_APP = new InjectionToken<boolean>('INSTALLED_APP', {
  providedIn: 'root',
  factory: () => runsInstalled(inject(DOCUMENT).defaultView),
});
