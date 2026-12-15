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

/**
 * How long to wait for the row to leave the page before giving up (a failed delete keeps it). A
 * list can refresh late (a slow disk, a busy tab), so this is generous.
 */
const WAIT_MS = 5000;

/** Two row deletes in the same editor closer together than this are one double click. */
const ROW_DELETE_WINDOW_MS = 350;

/** After a successful delete, suppress the rest of a multi-click sequence for this long. */
const POST_DELETE_CLICK_SHIELD_MS = 300;

/**
 * A guard for the «remove this row» buttons of one editor. Removing a row shifts the next row
 * under the pointer, so the second click of a double click would remove it too.
 *
 * The browser's click count (`event.detail`) follows the pointer across targets and is not a
 * reliable signal, so the guard goes by time alone: a delete within 350 ms of the previous
 * accepted pointer click in the same editor is refused, even if the target changed. Keyboard
 * activation bypasses the guard.
 *
 * Create one per editor (a field of the component) and call `allow()` at the top of the handler.
 */
export class RowDeleteGuard {
  private last = Number.NEGATIVE_INFINITY;

  constructor(
    private readonly windowMs = ROW_DELETE_WINDOW_MS,
    private readonly now: () => number = () => performance.now(),
  ) {}

  /**
   * True when this activation may go ahead (and starts a new window). Keyboard activations
   * (`detail` 0) always go ahead and start no window: a deliberate second Enter must work.
   */
  allow(event?: Event): boolean {
    if (event instanceof UIEvent && event.detail === 0) return true;
    const now = this.now();
    if (now - this.last < this.windowMs) return false;
    this.last = now;
    return true;
  }
}

/**
 * Ignores pointer clicks on the page for a moment. Call it when a confirm dialog closes on a
 * completed delete: a second click of a double click that was already in flight would otherwise
 * land on whatever lies under the closing dialog (another row's «Видалити», a link).
 *
 * Only clicks that continue a click sequence (`detail` ≥ 2) are swallowed; a fresh tap and a
 * keyboard activation are left alone. One helper serves every confirm dialog that
 * closes on delete.
 *
 * @returns a function that ends the shield early
 */
let activeShield: (() => void) | null = null;

export function swallowClicksBriefly(
  doc: Document = document,
  ms = POST_DELETE_CLICK_SHIELD_MS,
): () => void {
  // One shield at a time: a new one replaces any still running, so listeners never stack.
  activeShield?.();
  const swallow = (event: Event): void => {
    // Only the rest of a click sequence already in flight (a double click's second click):
    // a new, separate tap (detail 1) or a keyboard activation (detail 0) goes through.
    if (!(event instanceof UIEvent) || event.detail < 2) return;
    event.stopImmediatePropagation();
    event.preventDefault();
  };
  const types = ['click', 'dblclick', 'auxclick'] as const;
  for (const type of types) doc.addEventListener(type, swallow, true);
  const stop = (): void => {
    clearTimeout(timer);
    for (const type of types) doc.removeEventListener(type, swallow, true);
    if (activeShield === stop) activeShield = null;
  };
  const timer = setTimeout(stop, ms);
  activeShield = stop;
  return stop;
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
  if (!row) return () => undefined;
  const doc = row.ownerDocument;
  const active = doc.activeElement;
  if (!active || (!row.contains(active) && !active.closest('dialog'))) return () => undefined;

  // Keep the original fallback. Another page may reuse its selector if the user navigates away.
  const fallback = doc.querySelector<HTMLElement>(fallbackSelector);

  // Entries of the same kind only: a heading or a header row above the list is not an entry.
  const sameKind = (el: Element): boolean =>
    el.localName === row.localName && [...row.classList].every((c) => el.classList.contains(c));
  const entries = [...(row.parentElement?.children ?? [])].filter(sameKind);
  const index = entries.indexOf(row);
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
    const target = control ?? (fallback?.isConnected ? fallback : null);
    if (!(target instanceof HTMLElement)) return;
    if (!target.matches(FOCUSABLE) && !target.hasAttribute('tabindex')) {
      target.setAttribute('tabindex', '-1');
    }
    target.focus();
  };

  return () => {
    if (!row.isConnected) {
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
