/**
 * Whether a click came from the keyboard, a switch or a screen reader, not from a finger or a mouse.
 * Such a user cannot press and hold, and cannot repeat a press within half a second.
 *
 * These clicks have no press count and no pointer. TalkBack is different: its click has a pointer
 * type, but the button still counts as pressed, which never happens when a finger is lifted.
 */
export function isAssistiveClick(event: Event): boolean {
  if (!(event instanceof MouseEvent)) return false;
  const pointerType = (event as PointerEvent).pointerType;
  return pointerType ? event.buttons === 1 : event.detail === 0;
}
