import { computed, DOCUMENT, inject, signal } from '@angular/core';
import { APP_LOCAL_STORAGE_KEYS } from '../../core/app-storage';
import { liveQuerySignal } from '../../core/live-query-signal';
import type { Board } from '../../core/models';
import { ChildProfileRepository } from '../../core/services/child-profile-repository';

/**
 * Whose the printed boards are, and whether the sheets say so. A name is personal, so it prints only
 * when the teacher asks; the choice stays on this device. Call it in an injection context.
 */
export function printedName() {
  const storage = inject(DOCUMENT).defaultView;
  const profiles = liveQuerySignal(inject(ChildProfileRepository).profiles, { fallback: [] });
  const names = computed(
    () => new Map(profiles.value()?.map(({ id, displayName }) => [id, displayName.trim()])),
  );
  const read = () => {
    try {
      return storage?.localStorage.getItem(APP_LOCAL_STORAGE_KEYS.printChildName) === 'on';
    } catch {
      return false;
    }
  };
  const on = signal(read());
  /** The child's name, for the screen; empty when the board is for nobody in particular. */
  const of = (board: Pick<Board, 'childProfileId'>) =>
    names().get(board.childProfileId ?? '') ?? '';
  return {
    of,
    on: on.asReadonly(),
    /** False while a name that should print is not known yet. */
    ready: computed(() => !on() || !!profiles.value() || profiles.failed()),
    /** What the sheets say. */
    onSheet: (board: Pick<Board, 'childProfileId'>) => (on() ? of(board) : ''),
    set(value: boolean): void {
      on.set(value);
      try {
        storage?.localStorage.setItem(APP_LOCAL_STORAGE_KEYS.printChildName, value ? 'on' : 'off');
      } catch {
        // Storage may be blocked; the choice still holds for this page.
      }
    },
  };
}
