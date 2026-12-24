import { DestroyRef, Injectable, signal } from '@angular/core';
import { announceText, clearAnnouncement } from '../announce';
import { onDataCleared } from '../data-cleared';
import type { UndoDelete } from './undo-delete';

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
  readonly undo = signal<UndoDelete | undefined>(undefined);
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
  announce(text: string, owner: object | null, undo?: UndoDelete): void {
    if (owner !== this.current) return;
    this.offer(undo);
    announceText(this.message, text);
  }

  clear(): void {
    this.offer(undefined);
    clearAnnouncement(this.message);
  }

  /** The offer ends when another tab deletes all data: a child's details must not come back. */
  private offer(undo: UndoDelete | undefined): void {
    this.stopWatching?.();
    this.stopWatching = undo && onDataCleared(() => this.clear());
    this.undo.set(undo);
  }
}
