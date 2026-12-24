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
    if (!this.failed()) return;
    const address = this.image.getAttribute('src')!;
    // Safari only repeats the error when a failed address is set again, unless it was taken away.
    this.image.removeAttribute('src');
    this.image.src = address;
  }
}
