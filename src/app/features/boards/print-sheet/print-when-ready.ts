import { DestroyRef, DOCUMENT, ElementRef, inject } from '@angular/core';

/** For a print button: waits for the fonts and pictures of the component, then prints the page. */
export function printWhenReady(): () => Promise<void> {
  const element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  const destroyRef = inject(DestroyRef);
  const document = inject(DOCUMENT);
  return async () => {
    await Promise.allSettled([
      document.fonts?.ready,
      ...Array.from(element.querySelectorAll('img'), (image) => image.decode?.()),
    ]);
    if (!destroyRef.destroyed) document.defaultView?.print();
  };
}
