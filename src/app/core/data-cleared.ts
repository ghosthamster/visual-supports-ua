const CHANNEL = 'visual-supports-data-cleared';

/** Tells the app's other tabs that all data was deleted or replaced on purpose. */
export function announceDataCleared(): void {
  if (typeof BroadcastChannel === 'undefined') return;
  const channel = new BroadcastChannel(CHANNEL);
  channel.postMessage(null);
  channel.close();
}

/**
 * Calls `listener` when another tab deletes or replaces all data. A page that could put a deleted
 * item back must forget it then: it can hold a child's details. Returns a function that stops.
 */
export function onDataCleared(listener: () => void): () => void {
  if (typeof BroadcastChannel === 'undefined') return () => undefined;
  const channel = new BroadcastChannel(CHANNEL);
  channel.onmessage = listener;
  return () => channel.close();
}
