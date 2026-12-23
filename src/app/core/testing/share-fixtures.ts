import type { ReceivedShare, SharePayload } from '../share/board-share';

/** Narrows what a file or link brought to a board; throws when it is anything else. */
export function boardShare(payload: ReceivedShare): SharePayload {
  if (!('board' in payload)) throw new Error('Expected a board');
  return payload;
}
