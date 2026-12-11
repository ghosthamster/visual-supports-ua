// Dexie reads the global indexedDB when it first loads, so install the fake before any spec
// (or the services a spec imports) can pull Dexie in.
import 'fake-indexeddb/auto';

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
  | { Blob: typeof Blob }
  | undefined;
if (nodeBuffer) globalThis.Blob = nodeBuffer.Blob;

// jsdom has no modal <dialog>. A minimal stand-in keeps open state and close events.
const dialog = globalThis.HTMLDialogElement?.prototype;
if (dialog) {
  dialog.showModal = function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  dialog.close = function (this: HTMLDialogElement) {
    if (!this.hasAttribute('open')) return;
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
}
