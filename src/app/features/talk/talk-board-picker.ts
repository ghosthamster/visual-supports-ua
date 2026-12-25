import {
  ChangeDetectionStrategy,
  Component,
  DOCUMENT,
  ElementRef,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { swallowTapBurst } from '../../core/repeated-tap';
import type { TalkBoard } from '../../core/talk-board';
import { KidTileVisual } from '../kid-home/kid-tile-visual';
import { talkPicture } from '../kid-home/tile-picture';

/**
 * The boards a child can go to, over the board that is shown, so that nothing under it moves. The
 * open one is among them: every board keeps its place in the list, whichever is open.
 */
@Component({
  selector: 'app-talk-board-picker',
  imports: [KidTileVisual],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog #dialog aria-label="Дошки" (close)="closed.emit()">
      <div class="head">
        <h2>Дошки</h2>
        <button type="button" class="vs-btn vs-btn--secondary" (click)="leave($event)">
          Закрити
        </button>
      </div>
      @if (failed()) {
        <p role="alert">Не вдалося відкрити дошку.</p>
      }
      <ul>
        @for (board of boards(); track board.id) {
          <li>
            <button
              type="button"
              class="board"
              [attr.aria-current]="board.id === current() ? 'true' : null"
              (contextmenu)="$event.preventDefault()"
              (click)="pick(board.id, $event)"
            >
              <span class="picture">
                <app-kid-tile-visual kind="talk" [symbolId]="picture(board)" />
              </span>
              <span>{{ board.title }}</span>
            </button>
          </li>
        }
      </ul>
    </dialog>
  `,
  styles: `
    dialog {
      box-sizing: border-box;
      width: min(64rem, 100vw - 16px);
      max-width: none;
      max-height: calc(100vh - 16px);
      max-height: calc(100svh - 16px);
      padding: 0 min(var(--space-4), 16px) min(var(--space-4), 16px);
      border: 2px solid var(--color-border-strong);
      border-radius: var(--radius-xl);
      background: var(--color-surface);
      color: var(--color-text);
      overflow: hidden auto;
      overscroll-behavior: contain;
      &::backdrop {
        background: rgb(15 23 42 / 60%);
      }
    }
    /* The way back stays in view while a long list scrolls. */
    .head {
      position: sticky;
      top: 0;
      z-index: 1;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 4px 12px;
      padding: 8px 0;
      background: var(--color-surface);
    }
    .head .vs-btn {
      min-height: min(var(--touch-target-min), 64px);
      font-size: min(var(--text-base), 22px);
    }
    h2 {
      margin: 0;
      font-size: min(var(--text-xl, 1.5rem), 40px);
    }
    ul {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 8.25rem), 1fr));
      gap: 12px;
      margin: 0;
      padding: 4px;
      list-style: none;
    }
    li {
      display: grid;
      min-width: 0;
    }
    .board {
      position: relative;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 6px;
      min-width: 0;
      padding: 8px;
      border: 2px solid var(--color-border-strong);
      border-radius: var(--radius-lg);
      background: var(--color-surface);
      color: var(--color-text);
      font: inherit;
      font-weight: var(--weight-bold);
      line-height: var(--leading-tight);
      overflow-wrap: anywhere;
      cursor: pointer;
      touch-action: manipulation;
      -webkit-touch-callout: none;
      user-select: none;
    }
    .board[aria-current] {
      border-color: var(--color-primary);
      box-shadow: inset 0 0 0 3px var(--color-primary);
    }
    .picture {
      width: 100%;
      height: clamp(72px, 18vh, 120px);
    }
  `,
})
export class TalkBoardPicker {
  private readonly document = inject(DOCUMENT);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  readonly boards = input.required<readonly TalkBoard[]>();
  readonly current = input.required<string>();
  /** Another board than the open one. The host closes the picker when that board is there. */
  readonly picked = output<string>();
  /** However it was closed. A board that is still being opened must not come after that. */
  readonly closed = output<void>();
  protected readonly failed = signal(false);
  protected readonly picture = talkPicture;

  open(event: Event): void {
    const dialog = this.dialog().nativeElement;
    if (dialog.open) return;
    // The rest of a burst of taps must not choose the board that is now under the finger.
    swallowTapBurst(this.document, event);
    this.failed.set(false);
    dialog.showModal();
    dialog.querySelector<HTMLElement>('[aria-current]')?.focus();
  }

  /** The browser gives the focus back to the button that opened the list. */
  close(): void {
    this.dialog().nativeElement.close();
  }

  fail(): void {
    this.failed.set(true);
  }

  protected leave(event: Event): void {
    swallowTapBurst(this.document, event);
    this.close();
  }

  protected pick(id: string, event: Event): void {
    // Nor say the word that comes under the finger.
    swallowTapBurst(this.document, event);
    if (id === this.current()) this.close();
    else this.picked.emit(id);
  }
}
