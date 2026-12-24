import { BoardItem } from '../../core/models';
import { isCancelled } from '../../core/plan-change';

export type ScheduleStepStatus = 'done' | 'current' | 'next' | 'upcoming' | 'cancelled' | 'empty';

export interface ScheduleFocusState {
  /** Index of the first filled, not-yet-done step (the "Зараз" step), or null when all done/empty. */
  currentIndex: number | null;
  /** Index of the second filled, not-yet-done step (the "Далі" step), or null if none. */
  nextIndex: number | null;
  /** True when at least one step is to do and every such step is marked done. */
  allDone: boolean;
  /** Steps to do: with a picture and not cancelled. */
  filledCount: number;
  doneCount: number;
  statuses: readonly ScheduleStepStatus[];
}

/**
 * Pure helper computing current ("Зараз"), next ("Далі"), done, and upcoming step states
 * for a schedule board in show mode. A cancelled step is skipped and not counted.
 */
export function computeScheduleFocusState(items: readonly BoardItem[]): ScheduleFocusState {
  let currentIndex: number | null = null;
  let nextIndex: number | null = null;
  let filledCount = 0;
  let doneCount = 0;

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (!item.symbolId || isCancelled(item)) {
      continue;
    }
    filledCount++;
    if (item.done) {
      doneCount++;
      continue;
    }
    if (currentIndex === null) {
      currentIndex = i;
    } else if (nextIndex === null) {
      nextIndex = i;
    }
  }

  const statuses: ScheduleStepStatus[] = items.map((item, i) => {
    if (!item.symbolId) {
      return 'empty';
    }
    if (isCancelled(item)) {
      return 'cancelled';
    }
    if (item.done) {
      return 'done';
    }
    if (i === currentIndex) {
      return 'current';
    }
    if (i === nextIndex) {
      return 'next';
    }
    return 'upcoming';
  });

  return {
    currentIndex,
    nextIndex,
    allDone: filledCount > 0 && doneCount === filledCount,
    filledCount,
    doneCount,
    statuses,
  };
}
