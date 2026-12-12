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

/** «Крок 3 з 7». */
export function stepProgressLabel(position: number, total: number): string {
  return `Крок ${position + 1} з ${total}`;
}
