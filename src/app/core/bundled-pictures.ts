/**
 * Pictograms that ship with the app (`public/pictograms/<id>.png`, unchanged ARASAAC files), so that
 * the ready scales for a child in distress and everything for the shelter show their pictures without
 * a network from the first opening. The service worker stores them with the app: about 415 kB for
 * all, so add with care.
 */
const BUNDLED = new Set([
  2248, 2352, 2367, 2374, 2402, 2475, 3245, 3250, 4945, 5397, 6023, 6552, 6891, 8088, 9037, 9693,
  9815, 10177, 12260, 13024, 16315, 25082, 25191, 27482, 28614, 30391, 30484, 31680, 32140, 32648,
  32814, 32826, 34508, 35539, 36357, 37828, 38216, 39049, 39062, 39668,
]);

/** ARASAAC's own look, at a size the app shows. */
const USUAL_LOOK = /^https:\/\/static\.arasaac\.org\/pictograms\/(\d+)\/\1_(?:300|500)\.png$/;
/** The skin or hair of the settings. An outline for colouring (`color=false`) is another picture. */
const CHOSEN_LOOK = /^https:\/\/api\.arasaac\.org\/v1\/pictograms\/(\d+)\?(?!.*\bcolor=)/;

/** A whole address: views compare it with the `src` of an image that failed. */
function ownCopy(address: string, look: RegExp): string | undefined {
  const id = look.exec(address)?.[1];
  return id && BUNDLED.has(Number(id))
    ? new URL(`/pictograms/${id}.png`, document.baseURI).href
    : undefined;
}

/**
 * Where to show a picture from that is not stored: the app's own copy when it is the same picture,
 * because it does not wait for a network that may not be there. Only for showing, never for storing:
 * a record keeps the ARASAAC address, and `PictureBackfill` fetches the larger file by it.
 */
export function shownAddress(address: string): string {
  return ownCopy(address, USUAL_LOOK) ?? address;
}

/** What to show when `address` did not load. The usual skin and hair are better than no picture. */
export function pictureInstead(address: string): string | undefined {
  return ownCopy(address, USUAL_LOOK) ?? ownCopy(address, CHOSEN_LOOK);
}
