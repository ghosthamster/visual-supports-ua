import { Directive, ElementRef, inject, signal } from '@angular/core';

/**
 * A picture that does not load, mostly for want of a network, is not drawn: a child must not see the
 * browser's broken-picture sign. It keeps its place and its size, so nothing moves, and is asked for
 * again once the device is online. The words beside it must say the same as the picture.
 */
@Directive({
  selector: 'img[appHideBroken]',
  host: {
    '(error)': 'failed.set(true)',
    '(load)': 'failed.set(false)',
    '(window:online)': 'retry()',
    '[style.visibility]': "failed() ? 'hidden' : null",
  },
})
export class HideBrokenPicture {
  private readonly image = inject<ElementRef<HTMLImageElement>>(ElementRef).nativeElement;
  protected readonly failed = signal(false);

  protected retry(): void {
    // Setting the same address again starts a new request.
    if (this.failed()) this.image.src = this.image.getAttribute('src')!;
  }
}
