import { DestroyRef, Injectable, signal } from '@angular/core';
import { announceText, clearAnnouncement } from '../announce';
import { onDataCleared } from '../data-cleared';

/**
 * Takes a change back. A text says how it went when «… повернуто.» would not be the whole truth.
 */
export type Undo = () => Promise<boolean | string>;

/**
 * The status message a list page shows (in a `role="status"` element) after one of its entries is
 * deleted. A list entry's component is destroyed as soon as the list refreshes, so it hands the
 * message to this service instead of emitting an output the page might no longer receive.
 *
 * The service is shared by the whole app, so a message is tied to the page that started the
 * delete: the page calls {@link claim} when it is created, the card takes {@link owner} when the
 * delete starts, and {@link announce} drops the message if that page has been left in the
 * meantime (a slow delete must not appear on the next page).
 */
@Injectable({ providedIn: 'root' })
export class RemovalStatus {
  readonly message = signal('');
  /** Puts the deleted entry back, where the page can; offered beside the message. */
  readonly undo = signal<Undo | undefined>(undefined);
  /** What the message said about the entry on offer. */
  private offerText = '';
  private current: object | null = null;
  private stopWatching?: () => void;

  /** Called by a list page when it is created; ends when the page is destroyed. */
  claim(destroyRef: DestroyRef): void {
    const token = {};
    this.current = token;
    this.clear();
    destroyRef.onDestroy(() => {
      if (this.current !== token) return;
      this.current = null;
      this.clear();
    });
  }

  /** The page that is showing the status line now; take it when a delete starts. */
  owner(): object | null {
    return this.current;
  }

  /** Shows `text`, unless the page that started the delete (`owner`) is no longer the current one. */
  announce(text: string, owner: object | null, undo?: Undo): void {
    if (owner !== this.current) return;
    this.offer(undo);
    this.offerText = undo ? text : '';
    announceText(this.message, text);
  }

  /**
   * Shows `text` about something else on the page, such as a new copy, under the same rule. An offer
   * to undo stays, with its own words after `text`, so its button still says what it brings back.
   */
  note(text: string, owner: object | null): void {
    if (owner !== this.current) return;
    announceText(this.message, this.undo() ? `${text} ${this.offerText}` : text);
  }

  clear(): void {
    this.offer(undefined);
    this.offerText = '';
    clearAnnouncement(this.message);
  }

  /** The offer ends when another tab deletes all data: a child's details must not come back. */
  private offer(undo: Undo | undefined): void {
    this.stopWatching?.();
    this.stopWatching = undo && onDataCleared(() => this.clear());
    this.undo.set(undo);
  }
}
