/**
 * Whether a click came from the keyboard, a switch or a screen reader, not from a finger or a mouse.
 * Such a user cannot press and hold, and cannot repeat a press within half a second.
 *
 * A key and most screen readers give a click without a press count and without a pointer. Two
 * browsers let a screen reader's press look like a mouse, each with a trace no real click has:
 * - Chromium (TalkBack): the button still counts as pressed;
 * - WebKit since October 2026 (VoiceOver): the click has no place within its target.
 *
 * A finger («touch») or a pencil («pen») never counts, whatever else its click says: taking a
 * child's tap for a screen reader would open the easy way out.
 */
export function isAssistiveClick(event: Event): boolean {
  if (!(event instanceof MouseEvent)) return false;
  const pointerType = (event as PointerEvent).pointerType;
  if (!pointerType) return event.detail === 0;
  if (pointerType !== 'mouse') return false;
  return event.buttons === 1 || (event.offsetX === 0 && event.offsetY === 0);
}
