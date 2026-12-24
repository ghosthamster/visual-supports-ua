import {
  ChangeDetectionStrategy,
  Component,
  DOCUMENT,
  inject,
  Injectable,
  signal,
} from '@angular/core';

/** Knows whether a card on the page could not show its picture for want of a network. */
@Injectable({ providedIn: 'root' })
export class MissingPictures {
  private readonly win = inject(DOCUMENT).defaultView;
  readonly any = signal(false);

  /** Called by a card whose picture did not load. */
  report(): void {
    if (this.win?.navigator.onLine === false) this.any.set(true);
  }

  clear(): void {
    this.any.set(false);
  }
}

/** Says why some cards have words only. Editors show it above the cards. */
@Component({
  selector: 'app-missing-pictures-note',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<p role="status">
    @if (missing.any()) {
      Немає інтернету, тому деякі малюнки не видно. Вони з’являться, коли інтернет повернеться.
    }
  </p>`,
  styles: `
    p {
      margin: 0;
    }
    p:not(:empty) {
      margin-block: var(--space-2);
      font-weight: var(--weight-bold);
    }
  `,
  host: { '(window:online)': 'missing.clear()' },
})
export class MissingPicturesNote {
  protected readonly missing = inject(MissingPictures);

  constructor() {
    // What another page could not show does not matter here.
    this.missing.clear();
  }
}
