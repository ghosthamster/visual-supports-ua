/**
 * Strict checks for values that arrive from outside the app (a backup file, a shared board) and
 * end up in the page: colours go into styles, image URLs into requests, image bytes into blobs
 * the app origin serves. Anything that is not exactly what the app itself writes is rejected.
 */

/** A hex colour such as `#fff` or `#1f5c99` (what a colour input produces), with optional alpha. */
export function isHexColor(value: unknown): value is string {
  return (
    typeof value === 'string' && /^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(value)
  );
}

/** A colour field that may also be empty (the board then uses its own default colour). */
export function isOptionalHexColor(value: unknown): boolean {
  return value === undefined || value === '' || isHexColor(value);
}

const ARASAAC_HOSTS: readonly string[] = ['static.arasaac.org', 'api.arasaac.org'];

/** An https URL on exactly one of the two ARASAAC hosts, without credentials or a custom port. */
export function isArasaacImageUrl(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  return (
    url.protocol === 'https:' &&
    ARASAAC_HOSTS.includes(url.hostname) &&
    url.port === '' &&
    url.username === '' &&
    url.password === ''
  );
}

/** The image types a symbol may hold. Never SVG or HTML: those can run script on our origin. */
export const SYMBOL_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

/** True when the first bytes are the signature of the given image type. */
export function bytesMatchImageType(mimeType: string, head: Uint8Array): boolean {
  const startsWith = (at: number, bytes: readonly number[]) =>
    head.length >= at + bytes.length && bytes.every((byte, i) => head[at + i] === byte);
  const ascii = (text: string) => [...text].map((char) => char.charCodeAt(0));
  switch (mimeType) {
    case 'image/jpeg':
      return startsWith(0, [0xff, 0xd8, 0xff]);
    case 'image/png':
      return startsWith(0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case 'image/webp':
      return startsWith(0, ascii('RIFF')) && startsWith(8, ascii('WEBP'));
    default:
      return false;
  }
}
