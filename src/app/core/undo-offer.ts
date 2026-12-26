import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  DOCUMENT,
  effect,
  ElementRef,
  inject,
  Injector,
  input,
  linkedSignal,
  signal,
  viewChild,
} from '@angular/core';
import {
  type RemovalPlace,
  swallowClicksBriefly,
  takeRemovalPlace,
  whenGone,
} from './removal-focus';
import { RemovalStatus, type Undo } from './services/removal-status';
import { saveErrorMessage } from './storage-errors';

/** Where the offer is a bar at the bottom of the screen; the same query as in undo-offer.scss. */
const SMALL_SCREEN = '(max-width: 639.98px), (max-height: 600px)';

/** Room for the focus ring between the offer and the focused control. */
const FOCUS_GAP_PX = 12;

/**
 * The status line of a list page, and beside it the offer to bring the last deleted item back.
 * Put it above the list, always rendered: a live region must exist before its first message. The
 * cards announce through {@link RemovalStatus}, and the offer ends when the page is left.
 *
 * On a wide screen it follows the list under the page's header. On a small one it is a bar above the
 * navigation at the bottom, and gets the focus. The page stays where it was and is longer by
 * the height of the bar (`--undo-room`), so the last card can be scrolled clear of it.
 *
 * When the offer goes away, the focus returns to where the teacher was in the list.
 */
@Component({
  selector: 'app-undo-offer',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './undo-offer.scss',
  template: `
    <div
      #line
      class="status-line"
      [class.has-undo]="undo()"
      [class.idle]="!undo() && !status()"
      (focusin)="onFocusIn($event)"
    >
      <p #note id="removal-status" class="status-note" role="status">
        @let said = parts();
        <span class="said">{{ said[0] }}</span><span class="whose">{{ said[1] }}</span>
      </p>
      @if (undo()) {
        <div class="actions">
          <!-- Not disabled while it works: that would take the focus away from a failed try. -->
          <button
            #restore
            type="button"
            class="vs-btn vs-btn--secondary"
            aria-describedby="removal-status"
            [attr.aria-disabled]="undoing() || null"
            (click)="undoDelete()"
          >
            <!-- One child: the button is a flex box, which would drop the space between two. -->
            <span
              >Повернути<span class="thing"> {{ thing() }}</span></span
            >
          </button>
          <button
            type="button"
            class="vs-btn vs-btn--quiet"
            [attr.aria-disabled]="undoing() || null"
            (click)="dropUndo()"
          >
            Сховати
          </button>
        </div>
      }
      @if (undoError()) {
        <p class="error" role="alert">{{ undoError() }}</p>
      }
    </div>
  `,
})
export class UndoOffer {
  /** What is brought back, in the accusative: «Повернути …», «… повернуто.» */
  readonly thing = input.required<
    'дошку' | 'історію' | 'шкалу' | 'набір' | 'паспорт' | 'картинку' | 'завдання' | 'профіль'
  >();
  /** The id of the list's heading: it gets the focus when the list has no other place for it. */
  readonly heading = input.required<string>();

  private readonly document = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly removalStatus = inject(RemovalStatus);
  private readonly note = viewChild.required<ElementRef<HTMLElement>>('note');
  private readonly line = viewChild.required<ElementRef<HTMLElement>>('line');
  private readonly restore = viewChild<ElementRef<HTMLElement>>('restore');
  protected readonly status = this.removalStatus.message;
  protected readonly undo = this.removalStatus.undo;
  /**
   * «Дошку «Ранок» and « — Соня» видалено.»: on a small screen each part is cut by itself, so a long
   * title does not hide whose the item was (see `titleWithChild`).
   */
  protected readonly parts = computed(() => {
    const text = this.status();
    const at = this.undo() && text.endsWith('» видалено.') ? text.lastIndexOf(' — ') : -1;
    return at < 0 ? [text, ''] : [text.slice(0, at), text.slice(at)];
  });
  protected readonly undoing = signal(false);
  /** Belongs to the offer beside it, so it goes away with that offer. */
  protected readonly undoError = linkedSignal({ source: this.undo, computation: () => '' });
  /** What had the focus before the offer got it. */
  private cameFrom: Element | null = null;
  private place: RemovalPlace | undefined;
  private readonly returned = computed(() => {
    const thing = this.thing();
    return `${thing[0].toLocaleUpperCase('uk')}${thing.slice(1)} повернуто.`;
  });

  constructor() {
    // A message left over from an earlier visit must not be announced again, and a delete
    // started on another page must not announce here.
    this.removalStatus.claim(this.destroyRef);
    this.keepRoom();
    // The message comes a moment after the offer, when the confirm dialog is closed. Once for each
    // offer: a later message (a copy was made) must not take the focus away from the list.
    let shown: Undo | undefined;
    effect((onCleanup) => {
      const undo = this.undo();
      if (!undo || !this.status() || undo === shown) return;
      shown = undo;
      this.place = takeRemovalPlace();
      this.cameFrom = null;
      if (this.isBar()) {
        afterNextRender(
          () => {
            this.restore()?.nativeElement.focus({ preventScroll: true });
            this.place?.keepInSight();
          },
          { injector: this.injector },
        );
        // The browser knows of the room at the bottom too (see keepRoom), but not every one uses it
        // for the focus. By keyboard only: the page must not move between a press and its click.
        const stop = new AbortController();
        onCleanup(() => stop.abort());
        this.document.addEventListener(
          'focusin',
          ({ target }) => {
            if ((target as Element).matches(':focus-visible')) this.uncoverFocus();
          },
          stop,
        );
        return;
      }
      let last: EventTarget | null = null;
      afterNextRender(
        () => {
          last = this.document.activeElement;
          this.uncoverFocus();
        },
        { injector: this.injector },
      );
      // The focus moves to the next card when the list refreshes, which may be later than this. Up
      // to the first press only: the page must not move between a press and its click. A control that
      // gets the focus twice in a row had it all along: the teacher came back to the browser's window,
      // and may have scrolled away from it.
      const stop = new AbortController();
      onCleanup(() => stop.abort());
      const onFocus = ({ target }: FocusEvent) => {
        if (target === last) return;
        last = target;
        this.uncoverFocus();
      };
      this.document.addEventListener('focusin', onFocus, stop);
      this.document.addEventListener('pointerdown', () => stop.abort(), stop);
    });
  }

  protected async undoDelete(): Promise<void> {
    const undo = this.undo();
    if (!undo || this.undoing()) return;
    const owner = this.removalStatus.owner();
    const showReturned = this.place?.expectReturn();
    this.undoing.set(true);
    this.undoError.set('');
    try {
      const outcome = await undo();
      // The button is gone: the second tap of a double tap must not open the item under it.
      swallowClicksBriefly();
      // Another item may have been deleted meanwhile: its own offer stays.
      if (this.undo() !== undo) return;
      if (typeof outcome === 'string') {
        this.removalStatus.announce(outcome, owner);
        // It must be read, and stands above the list, maybe far up.
        this.afterMessage(() => {
          const note = this.note().nativeElement;
          note.setAttribute('tabindex', '-1');
          note.focus({ preventScroll: true });
          note.scrollIntoView?.({ block: 'center', behavior: 'instant' });
        });
        return;
      }
      this.removalStatus.announce(this.returned(), owner);
      this.focusList();
      const from = this.document.activeElement;
      // The message above the list moves it a little.
      if (showReturned) this.afterMessage(() => showReturned(from));
    } catch (error) {
      if (this.undo() !== undo) return;
      this.undoError.set(
        saveErrorMessage(error, `Не вдалося повернути ${this.thing()}. Спробуйте ще раз.`),
      );
    } finally {
      this.undoing.set(false);
    }
  }

  /** «Сховати»: the teacher does not want the item back. */
  protected dropUndo(): void {
    if (this.undoing()) return;
    swallowClicksBriefly();
    this.removalStatus.clear();
    this.focusList();
  }

  /**
   * The offer lies over the list: not over what has the focus now. On a wide screen, what comes after
   * the offer in the page belongs below it; higher up it is under the offer or the page's header.
   */
  private uncoverFocus(): void {
    const line = this.line().nativeElement;
    const view = this.document.defaultView;
    const active = this.document.activeElement;
    if (!active || line.contains(active) || active.closest('dialog')) return;
    if (this.isBar()) {
      const below = active.getBoundingClientRect().bottom + FOCUS_GAP_PX;
      const hidden = below - line.getBoundingClientRect().top;
      if (hidden > 0) view?.scrollBy({ top: hidden, behavior: 'instant' });
      return;
    }
    if (!(line.compareDocumentPosition(active) & Node.DOCUMENT_POSITION_FOLLOWING)) return;
    const [offer, focused] = [line.getBoundingClientRect(), active.getBoundingClientRect()];
    if (focused.top >= offer.bottom) return;
    view?.scrollBy(0, focused.top - offer.bottom - FOCUS_GAP_PX);
  }

  protected onFocusIn({ relatedTarget }: FocusEvent): void {
    if (!(relatedTarget instanceof Element)) return;
    if (!this.line().nativeElement.contains(relatedTarget)) this.cameFrom = relatedTarget;
  }

  private isBar(): boolean {
    return !!this.document.defaultView?.matchMedia?.(SMALL_SCREEN).matches;
  }

  /** While the offer is a bar, the page keeps room for it at its end and around the focus. */
  private keepRoom(): void {
    if (typeof ResizeObserver === 'undefined') return;
    const root = this.document.documentElement;
    const clear = () => {
      root.style.removeProperty('--undo-room');
      root.style.removeProperty('scroll-padding-bottom');
    };
    const observer = new ResizeObserver(([{ target }]) => {
      if (!this.undo() || getComputedStyle(target).position !== 'fixed') return clear();
      const { top, height } = target.getBoundingClientRect();
      root.style.setProperty('--undo-room', `${Math.ceil(height + FOCUS_GAP_PX)}px`);
      root.style.scrollPaddingBottom = `${Math.ceil(innerHeight - top + FOCUS_GAP_PX)}px`;
    });
    afterNextRender(() => observer.observe(this.line().nativeElement));
    this.destroyRef.onDestroy(() => {
      observer.disconnect();
      clear();
    });
  }

  /** Calls `then` once the announced message is on the page: it comes a moment later. */
  private afterMessage(then: () => void): void {
    const shown = effect(
      () => {
        if (!this.status()) return;
        shown.destroy();
        afterNextRender(then, { injector: this.injector });
      },
      { injector: this.injector },
    );
  }

  /**
   * The pressed button is gone: go on from where the teacher was in the list, without moving the page.
   * Else from the list's heading, or from here while a search hides it.
   */
  private focusList(): void {
    const { cameFrom, document } = this;
    this.cameFrom = null;
    if (cameFrom instanceof HTMLElement && cameFrom.isConnected && cameFrom !== document.body) {
      cameFrom.focus({ preventScroll: true });
      if (document.activeElement === cameFrom) {
        // «Нічого не знайдено» goes away when the item is back in the search.
        whenGone(cameFrom, () => {
          const lost = document.activeElement === document.body;
          if (lost && !this.undo() && !this.destroyRef.destroyed) this.focusList();
        });
        return;
      }
    }
    if (this.place?.focus()) return;
    for (const target of [document.getElementById(this.heading()), this.note().nativeElement]) {
      if (!target) continue;
      target.setAttribute('tabindex', '-1');
      target.focus();
      if (document.activeElement === target) return;
    }
  }
}
