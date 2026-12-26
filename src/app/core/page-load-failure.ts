import { DOCUMENT, inject, Injectable, signal } from '@angular/core';
import { Router } from '@angular/router';

/**
 * Whether the code of a page could not be loaded: no network, or a file of an older version that a
 * deploy has removed (the server then answers with `index.html`). In the words of Chromium and
 * Firefox, of WebKit, and of WebKit for a wrong MIME type.
 */
export function isChunkLoadError(error: unknown): boolean {
  return (
    error instanceof Error &&
    /dynamically imported module|module script failed|JavaScript MIME type/.test(error.message)
  );
}

/** The page that a link should have opened but whose code did not load. `<app-update>` shows it. */
@Injectable({ providedIn: 'root' })
export class PageLoad {
  private readonly router = inject(Router);
  private readonly document = inject(DOCUMENT);
  readonly failed = signal<{ url: string; busy?: boolean; text: string } | null>(null);

  report(url: string): void {
    const now = this.failed();
    // The attempt of `retry` goes on by itself.
    if (now?.busy && now.url === url) return;
    this.failed.set({ url, text: 'Сторінка не відкрилася. Перевірте інтернет.' });
  }

  /**
   * Only ever called by a press, so it cannot loop. The router goes first: it loses nothing and
   * asks the guards. It cannot help when the file is gone or the browser remembers the failure, so
   * then the address is loaded in full, but only when the server answers: otherwise the browser's own
   * error page would replace the app. An editor with unsaved work still asks (`beforeunload`).
   */
  async retry(): Promise<void> {
    const now = this.failed();
    if (!now || now.busy) return;
    const { url } = now;
    const trying = { url, busy: true, text: 'Пробуємо відкрити…' };
    this.failed.set(trying);
    let answers = false;
    let text = now.text;
    try {
      await this.router.navigateByUrl(url);
    } catch {
      answers = await fetch('/', {
        method: 'HEAD',
        cache: 'no-store',
        signal: AbortSignal.timeout(8000),
      }).then(
        ({ ok }) => ok,
        () => false,
      );
      if (!answers) text = 'Поки не вийшло. Перевірте інтернет і спробуйте трохи пізніше.';
    }
    // Another page has opened, or another one has failed meanwhile.
    if (this.failed() !== trying) return;
    this.failed.set({ url, text });
    if (answers) this.open(url);
  }

  /** Apart, so that tests can replace it (jsdom cannot navigate). */
  open(url: string): void {
    this.document.location.assign(url);
  }
}
