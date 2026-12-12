import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';
import { SymbolRecord } from '../../core/models';
import { SymbolLibraryService } from '../../core/services/symbol-library.service';
import { lineArtUrl } from './colouring';

/**
 * A pictogram as black-and-white line art, for colouring in. ARASAAC serves the outline
 * version itself. When that cannot be loaded (offline before it was ever shown, or a pictogram
 * without one) the saved colour picture is used instead, turned into black and white by a filter.
 */
@Component({
  selector: 'app-line-art',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[attr.data-symbol]': 'symbol().id',
    '[attr.data-line-art]': 'fallback() ? "filter" : "api"',
  },
  template: `
    @if (src(); as url) {
      <img
        crossorigin="anonymous"
        [src]="url"
        [alt]="alt()"
        [class.fallback]="fallback()"
        (error)="failed.set(true)"
      />
    }
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
      min-height: 0;
    }
    img {
      display: block;
      width: 100%;
      height: 100%;
      object-fit: contain;
      background: #fff;
    }
    .fallback {
      filter: grayscale(1) contrast(3);
    }
  `,
})
export class ActivityLineArt {
  readonly symbol = input.required<SymbolRecord>();
  readonly alt = input('');
  private readonly library = inject(SymbolLibraryService);
  /** Set when the outline could not be loaded for this picture. */
  protected readonly failed = signal(false);
  private readonly saved = signal('');
  private readonly outline = computed(() => lineArtUrl(this.symbol()));
  protected readonly fallback = computed(() => this.failed() || !this.outline());
  protected readonly src = computed(() => (this.fallback() ? this.saved() : this.outline()));

  constructor() {
    effect((cleanup) => {
      const record = this.symbol();
      this.failed.set(false);
      this.saved.set(this.library.acquireObjectUrl(record));
      if (record.imageBlob) cleanup(() => this.library.releaseObjectUrl(record.id));
    });
  }
}
