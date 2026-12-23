import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { SymbolRecord } from '../../core/models';
import { SymbolLibraryService } from '../../core/services/symbol-library.service';
import { lineArtUrl } from './colouring';
import { LineArtStatus } from './line-art-status';
import { pictureDeadline, PictureState, retryAddress, SheetPicture } from './picture-state';

/**
 * A pictogram as black-and-white line art, for colouring in. ARASAAC serves the outline
 * version itself. When that cannot be loaded (offline before it was ever shown, or a pictogram
 * without one) the saved colour picture is used instead, reduced to its outlines by the SVG
 * filter `vs-line-art` (see ActivitySheets). A plain grey-scale filter would print the coloured
 * areas as black shapes. The sheet shows a note and a retry button while this is the case.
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
        (load)="imageState.set('ready')"
        (error)="giveUp()"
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
      filter: url(#vs-line-art);
    }
  `,
})
export class ActivityLineArt implements SheetPicture {
  readonly symbol = input.required<SymbolRecord>();
  readonly alt = input('');
  private readonly library = inject(SymbolLibraryService);
  private readonly status = inject(LineArtStatus, { optional: true });
  readonly imageState = signal<PictureState>('loading');
  /** Set when the outline could not be loaded for this picture. */
  protected readonly failed = signal(false);
  private readonly saved = signal('');
  private readonly attempt = signal(0);
  private readonly outline = computed(() => {
    const url = lineArtUrl(this.symbol());
    return url && retryAddress(url, this.attempt());
  });
  protected readonly fallback = computed(() => this.failed() || !this.outline());
  protected readonly src = computed(() => (this.fallback() ? this.saved() : this.outline()));

  constructor() {
    effect(() => this.status?.report(this, this.fallback()));
    inject(DestroyRef).onDestroy(() => this.status?.report(this, false));
    effect((cleanup) => {
      const record = this.symbol();
      // «Спробувати ще раз» asks every picture to load its outline again.
      this.status?.retries();
      const shown = untracked(this.src);
      // Only the outlines that did not come are asked for again.
      if (untracked(() => this.failed() || this.imageState() === 'failed')) {
        this.attempt.update((n) => n + 1);
      }
      this.failed.set(false);
      this.saved.set(this.library.acquireObjectUrl(record));
      const next = untracked(this.src);
      // An outline that is already here is not loaded again, so nothing would report it ready.
      if (!next) this.imageState.set('failed');
      else if (next !== shown) this.imageState.set('loading');
      if (record.imageBlob) cleanup(() => this.library.releaseObjectUrl(record.id));
    });
    pictureDeadline(this.imageState, this.src, () => this.giveUp());
  }

  /** No outline: use the saved colour picture. Not even that: the picture is missing. */
  protected giveUp() {
    if (!this.fallback() && this.saved()) this.failed.set(true);
    else this.imageState.set('failed');
  }
}
