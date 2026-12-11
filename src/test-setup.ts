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
