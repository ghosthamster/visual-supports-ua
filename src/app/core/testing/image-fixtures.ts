/** First bytes of real files, so test images pass the signature check a backup import makes. */
export const JPEG_SIGNATURE = [0xff, 0xd8, 0xff, 0xe0] as const;
export const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;
/** `RIFF`, a size, then `WEBP`. */
export const WEBP_SIGNATURE = [
  0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
] as const;

/** A small blob with the signature of `type` followed by `tail` (a string or bytes). */
export function imageBlob(
  type: 'image/jpeg' | 'image/png' | 'image/webp',
  tail: string | ArrayLike<number> = '',
): Blob {
  const head =
    type === 'image/jpeg' ? JPEG_SIGNATURE : type === 'image/png' ? PNG_SIGNATURE : WEBP_SIGNATURE;
  const rest = typeof tail === 'string' ? new TextEncoder().encode(tail) : Uint8Array.from(tail);
  return new Blob([Uint8Array.from(head), rest], { type });
}
