/**
 * The Web Lock every open tab of the app holds (shared) for as long as it lives. The start-up
 * sweep needs it exclusively, and only if it is free at that moment, so it runs only when this is
 * the only open tab: another tab's editor may hold a clip in memory that the database does not
 * show as used.
 */
export const SWEEP_LOCK_NAME = 'vs-ua-recording-sweep-tabs';

/**
 * Takes this tab's place among the open tabs, and runs the orphan sweep when it is the only one.
 * Housekeeping: nothing here waits, throws or reports. This file is part of the first download and
 * must not import the database: the place is taken at start-up even if the sweep's code comes late
 * or never, so no other tab sweeps clips that an editor of this one holds.
 *
 * - The sweep asks for {@link SWEEP_LOCK_NAME} exclusively, `ifAvailable`: it is granted only when
 *   no tab holds it, and it never waits for one.
 * - This tab's own shared lock is requested while the exclusive one is still held, so it is
 *   queued right behind it and granted the moment the sweep ends: no other tab can sweep in
 *   between, and a tab that starts during the sweep finds the lock taken.
 * - `load` fetches the sweep's code under the lock, which can take long on a slow network. A tab
 *   opened meanwhile may already have an editor on the screen, so its waiting lock calls the sweep
 *   off. Editors of this tab are covered by `RecordingRepository.protectClips`.
 * - Where Web Locks do not exist there is no way to know about other tabs, so nothing is swept.
 */
export function sweepIfOnlyTab(
  load: () => Promise<() => Promise<unknown>>,
  locks: LockManager | undefined = globalThis.navigator?.locks,
): void {
  if (!locks) return;
  const stay = () =>
    locks
      .request(SWEEP_LOCK_NAME, { mode: 'shared' }, () => new Promise<never>(() => undefined))
      .catch(() => undefined);
  try {
    locks
      .request(SWEEP_LOCK_NAME, { mode: 'exclusive', ifAvailable: true }, async (lock) => {
        void stay();
        if (!lock) return;
        try {
          const sweep = await load();
          const { pending } = await locks.query();
          // One of the waiting requests is this tab's own.
          if (pending!.filter(({ name }) => name === SWEEP_LOCK_NAME).length > 1) return;
          await sweep();
        } catch {
          // Housekeeping: a failed sweep is simply tried again at the next start.
        }
      })
      .catch(() => undefined);
  } catch {
    // A browser that refuses the request (an insecure context, for example).
  }
}
