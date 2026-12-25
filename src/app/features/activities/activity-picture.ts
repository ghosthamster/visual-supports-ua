import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { SymbolRecord } from '../../core/models';
import { SymbolLibraryService } from '../../core/services/symbol-library.service';
import { SymbolCard } from '../boards/symbol-card/symbol-card';
import { pictureDeadline, PictureState, retryAddress, SheetPicture } from './picture-state';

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
      <span [class.long]="!labelPt() && label().length > 13" [style.font-size.pt]="labelPt()">{{
        label()
      }}</span>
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
    :host(.missing) ::ng-deep :is(img, .picture-missing) {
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
  /** Size of the label when the sheet has worked it out. */
  readonly labelPt = input<number>();
  readonly cardMm = input<number>();
  private readonly library = inject(SymbolLibraryService);
  readonly imageState = signal<PictureState>('loading');
  private readonly url = signal('');
  private readonly attempt = signal(0);
  protected readonly src = computed(() => retryAddress(this.url(), this.attempt()));

  constructor() {
    // Eager image loading includes off-screen sheets when the print dialog opens.
    effect((cleanup) => {
      const record = this.symbol();
      const url = this.library.acquireObjectUrl(record);
      if (!url) this.imageState.set('failed');
      else if (url !== untracked(this.url)) {
        this.imageState.set('loading');
        this.attempt.set(0);
      }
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
    if (this.imageState() !== 'failed' || !/^https?:/.test(this.url())) return;
    this.imageState.set('loading');
    this.attempt.update((n) => n + 1);
  }
}
