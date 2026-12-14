/**
 * Keyboard focus after a list entry is deleted.
 *
 * The focused «Видалити» button disappears together with its row, so the browser drops focus on
 * <body> and a keyboard or screen-reader user has to start again from the top of the page. The
 * rule: focus the main control of the next entry, else the previous one, else the fallback (the
 * list heading or the «create» button).
 *
 * Usage: call {@link rememberRemovalFocus} while the row is still on the page, then call the
 * returned function once the delete has succeeded (and any modal confirm dialog is closed). The
 * move happens as soon as the row is gone from the page, however the list is refreshed.
 */

const FOCUSABLE =
  'a[href], button:not(:disabled), select:not(:disabled), textarea:not(:disabled), ' +
  'input:not(:disabled):not([type="hidden"]), [tabindex]:not([tabindex="-1"])';

/** How long to wait for the row to leave the page before giving up (a failed delete keeps it). */
const WAIT_MS = 2000;

/**
 * True for the second and later click of a quick click sequence (a double click).
 *
 * A control that removes a row shifts the next row under the pointer, so the second click of a
 * double click would remove it too. Keyboard presses report 0 and ordinary clicks 1.
 */
export function isRepeatClick(event: Event): boolean {
  return typeof UIEvent !== 'undefined' && event instanceof UIEvent && event.detail > 1;
}

/**
 * @param trigger the control that started the delete (or anything inside the row)
 * @param rowSelector CSS selector of one list entry, matched with `closest` from `trigger`
 * @param fallbackSelector the element to focus when no other entry is left
 * @returns a function that moves focus once the row has left the page
 */
export function rememberRemovalFocus(
  trigger: EventTarget | null | undefined,
  rowSelector: string,
  fallbackSelector: string,
): () => void {
  const row = trigger instanceof Element ? trigger.closest(rowSelector) : null;
  const doc = row?.ownerDocument ?? (trigger instanceof Node ? trigger.ownerDocument : null);
  if (!doc) return () => undefined;

  // Entries of the same kind only: a heading or a header row above the list is not an entry.
  const sameKind = (el: Element): boolean =>
    !!row &&
    el.localName === row.localName &&
    [...row.classList].every((c) => el.classList.contains(c));
  const entries = row ? [...(row.parentElement?.children ?? [])].filter(sameKind) : [];
  const index = row ? entries.indexOf(row) : -1;
  const neighbour = entries[index + 1] ?? entries[index - 1] ?? null;

  const move = (): void => {
    // Respect a focus the user has already placed somewhere else.
    const active = doc.activeElement;
    if (active && active !== doc.body && active !== doc.documentElement && active.isConnected) {
      return;
    }
    const control = neighbour?.isConnected
      ? neighbour.matches(FOCUSABLE)
        ? neighbour
        : neighbour.querySelector<HTMLElement>(FOCUSABLE)
      : null;
    const target = control ?? doc.querySelector<HTMLElement>(fallbackSelector);
    if (!(target instanceof HTMLElement)) return;
    if (!target.matches(FOCUSABLE) && !target.hasAttribute('tabindex')) {
      target.setAttribute('tabindex', '-1');
    }
    target.focus();
  };

  return () => {
    if (!row || !row.isConnected) {
      move();
      return;
    }
    const observer = new MutationObserver(() => {
      if (row.isConnected) return;
      observer.disconnect();
      clearTimeout(timer);
      move();
    });
    const timer = setTimeout(() => observer.disconnect(), WAIT_MS);
    observer.observe(doc.body, { childList: true, subtree: true });
  };
}
