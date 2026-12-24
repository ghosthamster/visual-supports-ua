import {
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';
import type { SymbolRecord } from '../../core/models';
import { nearScreen, SymbolLibraryService } from '../../core/services/symbol-library.service';

/**
 * Shows a saved symbol. Acquires a shared object URL while rendered and releases it when the
 * symbol changes or the view is destroyed, so blob URLs never leak.
 */
@Component({
  selector: 'app-symbol-image',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `@if (src()) {
    <img crossorigin="anonymous" [src]="src()" alt="" loading="lazy" decoding="async" />
  }`,
  styles: `
    :host {
      display: block;
      width: 100%;
      height: 100%;
    }
    img {
      display: block;
      width: 100%;
      height: 100%;
      object-fit: contain;
    }
  `,
})
export class SymbolImage {
  private readonly library = inject(SymbolLibraryService);

  readonly symbol = input.required<SymbolRecord>();
  /** For a long list: the picture waits until it comes near the screen. */
  readonly whenNear = input(false, { transform: booleanAttribute });
  protected readonly src = signal('');
  private readonly near = nearScreen();

  constructor() {
    effect((onCleanup) => {
      const symbol = this.symbol();
      if (this.whenNear() && !this.near()) return;
      this.src.set(this.library.acquireObjectUrl(symbol));
      // Without a cached blob the service hands out the remote URL and keeps no reference.
      if (symbol.imageBlob) onCleanup(() => this.library.releaseObjectUrl(symbol.id));
    });
  }
}
