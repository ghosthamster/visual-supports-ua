/** The browser sends the click of a touch right after the finger is lifted. */
const RELEASE_GRACE_MS = 400;

/** What a lifted finger can still produce: an emulated mouse press (it moves focus), a click, a menu. */
const LATE_EVENTS = ['mousedown', 'mouseup', 'click', 'contextmenu'] as const;

let disarm: (() => void) | undefined;

/**
 * Call it when a press-and-hold has done its work while the finger is still down. The page may
 * change at that moment, and the browser aims the click at whatever is under the finger when it is
 * lifted: a control the person never pressed. Everything that belongs to this one press is
 * swallowed. The next press, and the keyboard, work at once.
 */
export function ignoreHoldRelease(win: Window | null | undefined): void {
  if (!win) return;
  disarm?.();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const swallow = (event: Event) => {
    // A key press on a button is a click without a press count.
    if (event.type === 'click' && (event as MouseEvent).detail === 0) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  const released = (event: PointerEvent) => {
    if (!event.isPrimary) return;
    clearTimeout(timer);
    timer = setTimeout(stop, RELEASE_GRACE_MS);
  };
  // A second finger is not primary while the first one is still down.
  const pressed = (event: PointerEvent) => {
    if (event.isPrimary) stop();
  };
  const stop = () => {
    clearTimeout(timer);
    for (const type of LATE_EVENTS) win.removeEventListener(type, swallow, true);
    win.removeEventListener('pointerup', released, true);
    win.removeEventListener('pointercancel', released, true);
    win.removeEventListener('pointerdown', pressed, true);
    if (disarm === stop) disarm = undefined;
  };
  for (const type of LATE_EVENTS) win.addEventListener(type, swallow, true);
  win.addEventListener('pointerup', released, true);
  win.addEventListener('pointercancel', released, true);
  win.addEventListener('pointerdown', pressed, true);
  disarm = stop;
}
