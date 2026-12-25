/** Inside it a held Enter presses a control only once: the views a child uses. */
export const ONE_PRESS = '[data-one-press]';
/** A control in there that takes a held key as a second press: for an adult, holding is a way out. */
const HOLDABLE = '[data-holdable]';

/**
 * The browser presses a button or a link again and again while Enter is held. One press must be one
 * action: a child who holds the key, or a switch that is held, would tick a whole board and reset it.
 *
 * So the repeats of a held Enter do nothing
 * - anywhere, when the focus has moved since the key went down: that press was not for this control
 *   (a tile under «До вибору», the link of a list under the exit button);
 * - within `ONE_PRESS`, also on the same control.
 *
 * Only repeats are kept away. A new press, a switch and a screen reader's click always go ahead, and
 * Space presses a button once by itself, when it is let go.
 */
export function ignoreHeldKeys(doc: Document): void {
  let pressed: EventTarget | null = null;
  doc.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'Enter') return;
      const { target } = event;
      if (!event.repeat) {
        pressed = target;
        return;
      }
      const inChildView =
        target instanceof Element && !!target.closest(ONE_PRESS) && !target.closest(HOLDABLE);
      if (target !== pressed || inChildView) event.preventDefault();
    },
    true,
  );
}
