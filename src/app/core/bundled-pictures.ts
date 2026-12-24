/**
 * Pictograms that ship with the app (`public/pictograms/<id>.png`, unchanged ARASAAC files), so that
 * the ready scales for a child in distress show their pictures without a network from the first
 * opening. The service worker stores them with the app: about 200 kB for all, so add with care.
 */
const BUNDLED = new Set([
  2352, 2367, 2374, 3245, 3250, 5397, 6552, 9037, 9693, 30391, 30484, 31680, 32648, 32826, 34508,
  35539, 37828, 38216, 39049, 39668,
]);

/** Address of the app's own copy of a picture, by its id in the library (`arasaac:2367`). */
export function bundledPicture(symbolId: string): string | undefined {
  const id = /^arasaac:(\d+)$/.exec(symbolId)?.[1];
  return id && BUNDLED.has(Number(id)) ? `/pictograms/${id}.png` : undefined;
}
