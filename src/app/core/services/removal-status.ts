import { Injectable, signal } from '@angular/core';

/**
 * The status message a list page shows (in a `role="status"` element) after one of its entries is
 * deleted. A list entry's component is destroyed as soon as the list refreshes, so it hands the
 * message to this service instead of emitting an output the page might no longer receive.
 */
@Injectable({ providedIn: 'root' })
export class RemovalStatus {
  readonly message = signal('');

  announce(text: string): void {
    this.message.set(text);
  }

  clear(): void {
    this.message.set('');
  }
}
