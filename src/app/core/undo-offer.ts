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
import { swallowClicksBriefly } from './removal-focus';
import { RemovalStatus, type Undo } from './services/removal-status';
import { saveErrorMessage } from './storage-errors';

/** Where the offer stays in the flow of the page; the same query as in undo-offer.scss. */
const SMALL_SCREEN = '(max-width: 639.98px), (max-height: 600px)';

/** Room for the focus ring between the offer and the focused control. */
const FOCUS_GAP_PX = 12;

/**
 * The status line of a list page, and beside it the offer to bring the last deleted item back.
 * Put it above the list, always rendered: a live region must exist before its first message. The
 * cards announce through {@link RemovalStatus}, and the offer ends when the page is left.
 *
 * On a small screen it would cover the search box or the buttons of a card if it stayed in sight
 * while the list scrolls. There it lies above the list, and the focus brings the teacher to it.
 */
@Component({
  selector: 'app-undo-offer',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './undo-offer.scss',
  template: `
    <div #line class="status-line" [class.has-undo]="undo()" [class.idle]="!undo() && !status()">
      <p #note id="removal-status" class="status-note" role="status">{{ status() }}</p>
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
            Повернути {{ thing() }}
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
    'дошку' | 'історію' | 'шкалу' | 'набір' | 'паспорт' | 'картинку'
  >();
  /** The id of the list's heading: it gets the focus when the offer goes away. */
  readonly heading = input.required<string>();

  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  private readonly removalStatus = inject(RemovalStatus);
  private readonly note = viewChild.required<ElementRef<HTMLElement>>('note');
  private readonly line = viewChild.required<ElementRef<HTMLElement>>('line');
  private readonly restore = viewChild<ElementRef<HTMLElement>>('restore');
  protected readonly status = this.removalStatus.message;
  protected readonly undo = this.removalStatus.undo;
  protected readonly undoing = signal(false);
  /** Belongs to the offer beside it, so it goes away with that offer. */
  protected readonly undoError = linkedSignal({ source: this.undo, computation: () => '' });
  private readonly returned = computed(() => {
    const thing = this.thing();
    return `${thing[0].toLocaleUpperCase('uk')}${thing.slice(1)} повернуто.`;
  });

  constructor() {
    // A message left over from an earlier visit must not be announced again, and a delete
    // started on another page must not announce here.
    this.removalStatus.claim(inject(DestroyRef));
    // The message comes a moment after the offer, when the confirm dialog is closed. Once for each
    // offer: a later message (a copy was made) must not take the focus away from the list.
    let shown: Undo | undefined;
    effect((onCleanup) => {
      const undo = this.undo();
      if (!undo || !this.status() || undo === shown) return;
      shown = undo;
      if (this.document.defaultView?.matchMedia?.(SMALL_SCREEN).matches) {
        afterNextRender(
          () => {
            const button = this.restore()?.nativeElement;
            button?.focus();
            // Safari sometimes leaves the page where it was while the list below is changing.
            button?.scrollIntoView?.({ block: 'nearest', behavior: 'instant' });
          },
          { injector: this.injector },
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
    this.undoing.set(true);
    this.undoError.set('');
    try {
      const outcome = await undo();
      // The button is gone: the second tap of a double tap must not open the item under it.
      swallowClicksBriefly();
      // Another item may have been deleted meanwhile: its own offer stays.
      if (this.undo() !== undo) return;
      this.removalStatus.announce(typeof outcome === 'string' ? outcome : this.returned(), owner);
      this.focusList();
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
   * On a wide screen the offer lies over the list: not over what has the focus now. What comes after
   * the offer in the page belongs below it; higher up it is under the offer or the page's header.
   */
  private uncoverFocus(): void {
    const line = this.line().nativeElement;
    const active = this.document.activeElement;
    if (!active || line.contains(active) || active.closest('dialog')) return;
    if (!(line.compareDocumentPosition(active) & Node.DOCUMENT_POSITION_FOLLOWING)) return;
    const [offer, focused] = [line.getBoundingClientRect(), active.getBoundingClientRect()];
    if (focused.top >= offer.bottom) return;
    this.document.defaultView?.scrollBy(0, focused.top - offer.bottom - FOCUS_GAP_PX);
  }

  /** The pressed button is gone: go on from the list, or from here while a search hides it. */
  private focusList(): void {
    const heading = this.document.getElementById(this.heading());
    for (const target of [heading, this.note().nativeElement]) {
      if (!target) continue;
      target.setAttribute('tabindex', '-1');
      target.focus();
      if (this.document.activeElement === target) return;
    }
  }
}
