import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  Injector,
  input,
  signal,
  untracked,
} from '@angular/core';
import { SymbolRecord } from '../../core/models';
import { SymbolLibraryService } from '../../core/services/symbol-library.service';
import { SymbolCard } from '../boards/symbol-card/symbol-card';
import { pictureDeadline, PictureState, SheetPicture } from './picture-state';

@Component({
  selector: 'app-activity-picture',
  imports: [SymbolCard],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[attr.data-symbol]': 'symbol().id', '[class.missing]': "imageState() === 'failed'" },
  template: `
    @if (cardMm(); as size) {
      <app-symbol-card
        mode="print"
        [printMm]="size"
        [imageUrl]="src()"
        [label]="symbol().labelUk"
        labelPosition="none"
        stepColor="#000"
      />
    } @else if (src()) {
      <img crossorigin="anonymous" [src]="src()" [alt]="label() ? '' : symbol().labelUk" />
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
    /* Printed without its picture, a card shows its words and no broken-image icon. */
    :host(.missing) ::ng-deep img {
      visibility: hidden;
    }
    .long {
      font-size: 0.85em;
    }
  `,
})
export class ActivityPicture implements SheetPicture {
  readonly symbol = input.required<SymbolRecord>();
  readonly label = input('');
  readonly cardMm = input<number>();
  private readonly library = inject(SymbolLibraryService);
  private readonly injector = inject(Injector);
  readonly imageState = signal<PictureState>('loading');
  private readonly url = signal('');
  private readonly reloading = signal(false);
  protected readonly src = computed(() => (this.reloading() ? '' : this.url()));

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
    // These events do not bubble. Capturing them covers the picture inside a symbol card too.
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    host.addEventListener('load', () => this.imageState.set('ready'), true);
    host.addEventListener('error', () => this.imageState.set('failed'), true);
    pictureDeadline(this.imageState, this.src, () => this.imageState.set('failed'));
  }

  /** Asks for a missing picture again. A record without any image stays missing. */
  retry() {
    if (this.imageState() !== 'failed' || !this.url()) return;
    this.imageState.set('loading');
    // The same address loads again only in a new image element.
    this.reloading.set(true);
    afterNextRender(() => this.reloading.set(false), { injector: this.injector });
  }
}
