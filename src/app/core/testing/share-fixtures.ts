import { isStoryShare, type ReceivedShare, type SharePayload } from '../share/board-share';

/** Narrows what a file or link brought to a board; throws when it is a story. */
export function boardShare(payload: ReceivedShare): SharePayload {
  if (isStoryShare(payload)) throw new Error('Expected a board, got a story');
  return payload;
}
