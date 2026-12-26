import { DOCUMENT, inject, Injectable } from '@angular/core';
import { NavigationEnd, NavigationError, NavigationStart, Router } from '@angular/router';

/** What finds the same control again when its page is drawn anew. */
const MARKS = ['data-tile', 'href', 'id'] as const;
/** Never focused on the way back: a tablet would open its keyboard. */
const FIELD = 'input, select, textarea, [contenteditable]';
interface Used {
  mark: (typeof MARKS)[number];
  value: string;
  nth: number;
}

function focus(element: HTMLElement): boolean {
  element.focus({ preventScroll: true });
  return element.ownerDocument.activeElement === element;
}

/** How long a page may take to show its heading, or the list its link, before the focus is left alone. */
const WAIT_MS = 10_000;

/**
 * A pressed link or button goes away with its page, and the focus with it: a keyboard, a switch or
 * a screen reader would start again from the top of the document. This gives the focus a place on
 * the new page: its heading, or on the way back the link or tile that was used.
 *
 * It only fills a gap. A control that stays (the main menu) keeps the focus, and so does whatever
 * the page itself has focused. Nothing happens for the first page, for a change of the address
 * within a page (filters), and for a link to a part of a page (#). Nothing is scrolled, and a field
 * is never focused: on a phone the keyboard would open.
 */
@Injectable({ providedIn: 'root' })
export class PageFocus {
  private readonly document = inject(DOCUMENT);
  private readonly router = inject(Router);
  /** By page: the control that was used last to leave it. */
  private readonly used = new Map<string, Used>();
  private stopWaiting: () => void = () => undefined;

  start(): void {
    let page: string | undefined;
    let back = false;
    this.router.events.subscribe((event) => {
      if (event instanceof NavigationStart) {
        const { extras, trigger } = this.router.currentNavigation() ?? {};
        back = (trigger ?? event.navigationTrigger) === 'popstate' || !!extras?.replaceUrl;
        if (page === undefined) return;
        const used = this.describe(this.document.activeElement);
        if (used) this.used.set(page, used);
        else this.used.delete(page);
      } else if (event instanceof NavigationEnd) {
        const [path, fragment] = event.urlAfterRedirects.split('#');
        const next = path.split('?')[0];
        const changed = page !== undefined && page !== next;
        page = next;
        if (!changed) return;
        this.stopWaiting();
        if (fragment === undefined) this.focusPage(back ? this.used.get(next) : undefined);
      } else if (event instanceof NavigationError) {
        // The first page did not load: the one that opens after «Спробувати ще раз» is another.
        page ??= '';
      }
    });
  }

  private describe(active: Element | null): Used | undefined {
    if (!active?.closest('main') || active.matches(FIELD)) return undefined;
    for (const mark of MARKS) {
      const value = active.getAttribute(mark);
      if (value) return { mark, value, nth: this.all(mark, value).indexOf(active) };
    }
    return undefined;
  }

  private all(mark: string, value: string): Element[] {
    return [...this.document.querySelectorAll(`main [${mark}]`)].filter(
      (element) => element.getAttribute(mark) === value,
    );
  }

  /** Gives the focus to the heading of the page, and returns it. */
  focusHeading(): HTMLElement | undefined {
    return [...this.document.querySelectorAll<HTMLElement>('main h1')].find((heading) => {
      if (!heading.hasAttribute('tabindex')) heading.tabIndex = -1;
      return focus(heading);
    });
  }

  /** The page may still be loading, and its heading may be replaced once it has loaded. */
  private focusPage(used: Used | undefined): void {
    const { document } = this;
    let own: HTMLElement | undefined;
    const update = (): void => {
      const { activeElement: active, body } = document;
      // The message about a page that did not load goes away with its pressed button.
      const lost = !active || active === body || !!active.closest('.page-failure');
      if (!lost && active !== own) return stop();
      // The teacher has pressed beside it.
      if (lost && own?.isConnected) return stop();
      const back = used && this.all(used.mark, used.value)[used.nth];
      if (back instanceof HTMLElement && focus(back)) return stop();
      if (!lost) return;
      own = this.focusHeading();
    };
    const observer = new MutationObserver(update);
    const timer = setTimeout(() => stop(), WAIT_MS);
    // Who has started to use the page is not moved any more. A key that is still held is no start.
    const abort = new AbortController();
    const onUse = (event: Event): void => {
      if (own && !(event as KeyboardEvent).repeat) stop();
    };
    const options = { capture: true, passive: true, signal: abort.signal };
    for (const type of ['keydown', 'pointerdown']) document.addEventListener(type, onUse, options);
    const stop = (this.stopWaiting = () => {
      observer.disconnect();
      clearTimeout(timer);
      abort.abort();
    });
    observer.observe(document.body, { childList: true, subtree: true });
    update();
  }
}
