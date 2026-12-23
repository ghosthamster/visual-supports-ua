// Dexie reads the global indexedDB when it first loads, so install the fake before any spec
// (or the services a spec imports) can pull Dexie in.
import 'fake-indexeddb/auto';
import { afterEach } from 'vitest';

/**
 * Runs before any spec imports (so before Dexie loads).
 *
 * Dexie records the global Blob constructor at load time and deep-clones anything built by a
 * different constructor as a plain object. fake-indexeddb copies records with Node's
 * structuredClone, which returns Node's native Blob, while jsdom installs its own Blob.
 * Using Node's Blob everywhere keeps one constructor, as in a real browser.
 */
const nodeProcess = (globalThis as { process?: { getBuiltinModule?(id: string): unknown } })
  .process;
const nodeBuffer = nodeProcess?.getBuiltinModule?.('node:buffer') as
  { Blob: typeof Blob } | undefined;
if (nodeBuffer) globalThis.Blob = nodeBuffer.Blob;

// Older jsdom has no modal <dialog>. Install a minimal stand-in only for what is missing, so a
// newer jsdom with a native implementation is never overridden. Like a browser, `close` is
// queued as a task after the dialog closes rather than fired synchronously.
const dialog = globalThis.HTMLDialogElement?.prototype;
if (dialog) {
  if (typeof dialog.showModal !== 'function') {
    dialog.showModal = function (this: HTMLDialogElement) {
      this.setAttribute('open', '');
    };
  }
  if (typeof dialog.close !== 'function') {
    dialog.close = function (this: HTMLDialogElement) {
      if (!this.hasAttribute('open')) return;
      this.removeAttribute('open');
      setTimeout(() => this.dispatchEvent(new Event('close')), 0);
    };
  }
}

// Specs share one window. A spec that finishes a press-and-hold and never lifts the finger leaves
// `ignoreHoldRelease` waiting for it; the next press ends that wait, as it does on a real screen.
afterEach(() => {
  window.dispatchEvent(new PointerEvent('pointerdown', { isPrimary: true }));
});
