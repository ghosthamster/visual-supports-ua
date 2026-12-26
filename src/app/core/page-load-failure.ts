import { inject, Injectable, signal } from '@angular/core';
import { Router } from '@angular/router';

/**
 * Whether the code of a page could not be loaded: no network, or a file of an older version that a
 * deploy has removed (the server then answers with `index.html`). In the words of Chromium and
 * Firefox, and of WebKit («Importing a module script failed.» or «… is canceled.», and for a wrong
 * MIME type «'text/html' is not a valid JavaScript MIME type»).
 */
export function isChunkLoadError(error: unknown): boolean {
  return /imported module|module script|JavaScript MIME/.test(`${(error as Error)?.message}`);
}

interface Failure {
  url: string;
  text: string;
  /** There is a page under the message. */
  closable: boolean;
  busy?: boolean;
}

/** The page that a link should have opened but whose code did not load. `<app-update>` shows it. */
@Injectable({ providedIn: 'root' })
export class PageLoad {
  private readonly router = inject(Router);
  readonly failed = signal<Failure | null>(null);

  /** Any other navigation ends the message, and with it an attempt that still waits for an answer. */
  started(url: string): void {
    const now = this.failed();
    if (!now?.busy || now.url !== url) this.failed.set(null);
  }

  report(url: string, closable: boolean): void {
    // The attempt of `retry` goes on by itself.
    if (this.failed()?.busy) return;
    this.failed.set({ url, closable, text: 'Сторінка не відкрилася. Перевірте інтернет.' });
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
    const trying = { ...now, busy: true, text: 'Пробуємо…' };
    this.failed.set(trying);
    let answers: boolean | undefined;
    let text = now.text;
    try {
      await this.router.navigateByUrl(now.url);
    } catch {
      const signal = AbortSignal.timeout(8000);
      const answer = fetch('/', { method: 'HEAD', cache: 'no-store', signal });
      answers = (await answer.catch(() => null))?.ok;
      if (!answers) text = 'Поки немає зв’язку.';
    }
    // Another page has opened, or another one has failed meanwhile.
    if (this.failed() !== trying) return;
    this.failed.set({ ...now, text });
    if (answers) this.open(now.url);
  }

  /** Apart, so that tests can replace it (jsdom cannot navigate). */
  open(url: string): void {
    location.assign(url);
  }
}
