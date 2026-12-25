/**
 * Every key the app keeps in the browser's `localStorage` and `sessionStorage`, in one place.
 *
 * «Видалити всі дані» removes all of them ({@link clearAppStorage}), so a new key must be added
 * here and nowhere else: `scripts/storage-keys.test.mjs` fails when a key is spelled out in
 * another file. The modules that own a key re-export it under their own name.
 *
 * Not listed: Cache Storage (the offline copy of the app, its voice files and downloaded
 * pictograms). That holds public files, not the teacher's data.
 */
export const APP_LOCAL_STORAGE_KEYS = {
  theme: 'vs-ua-theme',
  voice: 'vs-ua-voice',
  /** Marks the dictionary voice files as downloaded for offline use. */
  voiceOffline: 'vs-ua-voice-offline',
  kidHome: 'vs-ua-kid-home',
  /** The tiles of the children who have a set of their own. */
  kidHomeSets: 'vs-ua-kid-home-sets',
  /** Whose child screen was arranged or opened last: a profile id, nothing for the common one. */
  kidHomeChild: 'vs-ua-kid-home-child',
  /** The installed app was left in a child session: a cold start opens `/kid` again. */
  kidSessionInstalled: 'vs-ua-kid-session-installed',
  timer: 'vs-ua-timer',
  /** Picture addresses that no longer exist at ARASAAC, so they are not asked for at every start. */
  picturesGone: 'vs-ua-pictures-gone',
  paper: 'vs.paper.v1',
  games: 'vs.games.v1',
  activities: 'vs.activities.v1',
  cardSetsPrintSettings: 'vs.cardSets.printSettings',
  /** Words a teacher added to a ready card set or switched off in it. */
  cardSetChanges: 'vs.cardSets.changes.v1',
  welcomeDismissed: 'vs-ua-welcome-dismissed',
  syllables: 'vs.syllables.v1',
  /** The short «right» / «try again» / «done» sounds in the games; on unless set to `off`. */
  feedbackSound: 'vs-ua-feedback-sound',
  /** Printed board sheets say whose they are; off unless set to `on`. */
  printChildName: 'vs-ua-print-child-name',
  /** Without it, filters of lists kept in the browser's history are not read; see `list-filters.ts`. */
  listFilters: 'vs-ua-list-filters',
  /** When everything was last saved to a file, and when the reminder of it was put off. */
  backupReminder: 'vs-ua-backup-reminder',
} as const;

export const APP_SESSION_STORAGE_KEYS = {
  kidSession: 'vs-ua-kid-session',
  /** The timer on screen, so a reload goes on from its real end time. */
  timerRun: 'vs-ua-timer-run',
} as const;

function removeAll(storage: () => Storage, keys: readonly string[]): void {
  for (const key of keys) {
    try {
      storage().removeItem(key);
    } catch {
      // Storage may be blocked; there is nothing to clear then.
    }
  }
}

/**
 * Removes every key above from this browser. Services that keep a copy in memory (theme, voice,
 * kid home, kid session, welcome, voice download) must be reset by the caller afterwards.
 */
export function clearAppStorage(): void {
  removeAll(() => localStorage, Object.values(APP_LOCAL_STORAGE_KEYS));
  removeAll(() => sessionStorage, Object.values(APP_SESSION_STORAGE_KEYS));
}
