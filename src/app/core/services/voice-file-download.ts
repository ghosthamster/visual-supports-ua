/** How many files are fetched at the same time. */
export const VOICE_DOWNLOAD_CONCURRENCY = 4;
/** A file that has not arrived after this long counts as failed (the rest carry on). */
export const VOICE_FILE_TIMEOUT_MS = 30_000;

/** Reads a dictionary download through the network or the worker, including its response body. */
export async function readVoiceFile<T>(
  url: URL,
  signal: AbortSignal,
  read: (response: Response, body: ReadableStream<Uint8Array>) => Promise<T>,
): Promise<T | undefined> {
  if (signal.aborted) return undefined;
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(abort, VOICE_FILE_TIMEOUT_MS);
  try {
    const response = await fetch(url, { signal: controller.signal });
    const { body } = response;
    // A dev server may answer a missing file with the app's HTML page and status 200.
    if (
      response.status !== 200 ||
      response.headers?.get('content-type')?.includes('text/html') ||
      !body
    ) {
      await body?.cancel();
      return undefined;
    }
    const value = await read(response, body);
    return controller.signal.aborted ? undefined : value;
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', abort);
  }
}
