import {
  ChangeDetectionStrategy,
  Component,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { SymbolRecord } from '../../core/models';
import { SymbolLibraryService } from '../../core/services/symbol-library.service';
import { SymbolCard } from '../boards/symbol-card/symbol-card';

@Component({
  selector: 'app-activity-picture',
  imports: [SymbolCard],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[attr.data-symbol]': 'symbol().id' },
  template: `
    @if (cardMm(); as size) {
      <app-symbol-card
        mode="print"
        [printMm]="size"
        [imageUrl]="url()"
        [label]="symbol().labelUk"
        labelPosition="none"
        stepColor="#000"
      />
    } @else if (url()) {
      <img
        crossorigin="anonymous"
        [src]="url()"
        [alt]="label() ? '' : symbol().labelUk"
        (load)="imageState.set('ready')"
        (error)="imageState.set('failed')"
      />
    }
    @if (label()) {
      <span [class.long]="label().length > 13">{{ label() }}</span>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 1mm;
      min-width: 0;
      min-height: 0;
      padding: 1mm;
      text-align: center;
      font-weight: 800;
      line-height: 1.1;
      overflow-wrap: anywhere;
    }
    img {
      flex: 1 1 0;
      min-height: 0;
      width: 100%;
      object-fit: contain;
    }
    .long {
      font-size: 0.85em;
    }
  `,
})
export class ActivityPicture {
  readonly symbol = input.required<SymbolRecord>();
  readonly label = input('');
  readonly cardMm = input<number>();
  private readonly library = inject(SymbolLibraryService);
  readonly imageState = signal<'loading' | 'ready' | 'failed'>('loading');
  protected readonly url = signal('');

  constructor() {
    // Eager image loading includes off-screen sheets when the print dialog opens.
    effect((cleanup) => {
      const record = this.symbol();
      const url = this.library.acquireObjectUrl(record);
      if (!url) this.imageState.set('failed');
      else if (url !== untracked(this.url)) this.imageState.set('loading');
      this.url.set(url);
      if (record.imageBlob) cleanup(() => this.library.releaseObjectUrl(record.id));
    });
  }
}
