import { ChangeDetectionStrategy, Component, effect, inject, input, signal } from '@angular/core';
import { CancelMark } from '../boards/cancel-mark';
import { nearScreen, SymbolLibraryService } from '../../core/services/symbol-library.service';

@Component({
  selector: 'app-preview-symbol',
  imports: [CancelMark],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `@if (src()) {
    <img crossorigin="anonymous" decoding="async" [src]="src()" alt="" (error)="src.set('')" />
    @if (cancelled()) {
      <app-cancel-mark />
    }
  }`,
  styles: `
    :host {
      position: relative;
      width: 22%;
      max-width: 5rem;
      aspect-ratio: 1;
      border: var(--line);
      border-radius: 10px;
      background: var(--color-pictogram-bg, white);
      overflow: hidden;
    }
    :host:empty {
      background: var(--surface);
      border-style: dashed;
    }
    img {
      width: 100%;
      height: 100%;
      object-fit: contain;
    }
  `,
})
export class PreviewSymbol {
  private readonly library = inject(SymbolLibraryService);
  readonly id = input.required<string | null>();
  /** The step is cancelled: its picture is crossed out. */
  readonly cancelled = input(false);
  protected readonly src = signal('');
  private readonly near = nearScreen();

  constructor() {
    effect((cleanup) => {
      const id = this.id();
      this.src.set('');
      if (!id || !this.near()) return;
      let cancelled = false;
      let acquired = false;
      cleanup(() => {
        cancelled = true;
        if (acquired) this.library.releaseObjectUrl(id);
      });
      this.library
        .get(id)
        .then((record) => {
          if (!record || cancelled) return;
          this.src.set(this.library.acquireObjectUrl(record));
          acquired = !!record.imageBlob;
        })
        .catch(() => {
          // A missing or unreadable thumbnail leaves its slot empty.
        });
    });
  }
}
