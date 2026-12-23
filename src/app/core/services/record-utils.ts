export function newId(): string {
  if (crypto.randomUUID) return crypto.randomUUID();

  // randomUUID needs a secure context, while getRandomValues is also available over HTTP.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join('-');
}

export function requiredLabel(text: string): string {
  const label = text.trim();
  if (!label) throw new Error('Введіть підпис.');
  return label;
}

const COPY_SUFFIX = ' (копія)';

/** The title of a copy: one «(копія)», however often it was copied, within the editor's limit. */
export function copyTitle(title: string, maxLength: number): string {
  const base = title
    .trimEnd()
    .replace(/(?:\s+\(копія\))+$/, '')
    .slice(0, maxLength - COPY_SUFFIX.length)
    .trimEnd();
  return base + COPY_SUFFIX;
}
