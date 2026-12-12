/** Pure helpers for the «По одному кроку» view of a schedule. */

export type StepAction = 'next' | 'back';

/**
 * The key that moves between steps: Space, Enter and → go on, ← goes back. Anything else
 * (including modified keys) is left to the browser.
 */
export function stepKeyAction(
  event: Pick<KeyboardEvent, 'key' | 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey'>,
): StepAction | null {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return null;
  switch (event.key) {
    case ' ':
    case 'Spacebar':
    case 'Enter':
    case 'ArrowRight':
      return 'next';
    case 'ArrowLeft':
      return 'back';
    default:
      return null;
  }
}

/**
 * Where the view starts and resumes: the first step not yet done, or `done.length` (the finish
 * screen) when every step is done.
 */
export function startPosition(done: readonly boolean[]): number {
  const open = done.indexOf(false);
  return open === -1 ? done.length : open;
}

/**
 * Keeps a position inside the steps. The finish screen (`total`) is only reachable once every
 * step is done; before that the last step is the furthest the view can go.
 */
export function clampPosition(position: number, total: number, allDone: boolean): number {
  const furthest = allDone ? total : total - 1;
  return Math.max(0, Math.min(position, furthest));
}

/**
 * Where the view is, given where the teacher moved to (`null` follows the board) and the
 * steps' done state. A finish screen the steps no longer justify (a step was added or came
 * undone elsewhere) goes to the first open step instead of sticking to the last one.
 */
export function resolvePosition(wanted: number | null, done: readonly boolean[]): number {
  const total = done.length;
  const start = startPosition(done);
  if (wanted === null) return start;
  const allDone = total > 0 && start === total;
  if (wanted >= total && !allDone) return start;
  return clampPosition(wanted, total, allDone);
}

/**
 * Where «Готово, далі» goes from `position` once that step is done: the next step that is not
 * done yet, then (when the teacher went back over finished steps) the first one before it, and
 * `done.length` (the finish screen) when nothing is left.
 */
export function nextPosition(done: readonly boolean[], position: number): number {
  const total = done.length;
  for (let i = position + 1; i < total; i++) if (!done[i]) return i;
  for (let i = 0; i < Math.min(position, total); i++) if (!done[i]) return i;
  return total;
}

/** «Крок 3 з 7». */
export function stepProgressLabel(position: number, total: number): string {
  return `Крок ${position + 1} з ${total}`;
}
