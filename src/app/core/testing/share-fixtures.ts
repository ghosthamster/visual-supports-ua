import {
  isStoryShare,
  isTalkShare,
  type ReceivedShare,
  type SharePayload,
} from '../share/board-share';

/** Narrows what a file or link brought to a board; throws when it is anything else. */
export function boardShare(payload: ReceivedShare): SharePayload {
  if (isStoryShare(payload) || isTalkShare(payload)) throw new Error('Expected a board');
  return payload;
}
