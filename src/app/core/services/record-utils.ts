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
  const base = withoutCopySuffix(title)
    .slice(0, maxLength - COPY_SUFFIX.length)
    .trimEnd();
  return base + COPY_SUFFIX;
}

function withoutCopySuffix(title: string): string {
  return title.trimEnd().replace(/(?:\s+\(копія\))+$/, '');
}

/** Who a copy is for: a child's id, null for nobody; undefined leaves it with the original's child. */
export type CopyFor = string | null | undefined;

/**
 * The title of a copy. For another child it stays as it was (the list shows the child under it),
 * unless that child already has one with this title. The child's name never goes into the title:
 * titles are shared, names are not.
 */
export function copyTitleFor(
  original: { title: string; childProfileId?: string },
  childProfileId: string | undefined,
  siblings: readonly { title: string }[],
): string {
  const title = withoutCopySuffix(original.title.trim());
  const taken =
    original.childProfileId === childProfileId || siblings.some((other) => other.title === title);
  return taken ? title + COPY_SUFFIX : title;
}

const FROM_FILE_SUFFIX = ' (з файлу)';

/** The title of the file's version of an item when both versions are kept. */
export function titleFromFile(title: string, maxLength = Infinity): string {
  const base = title
    .trimEnd()
    .replace(/(?:\s+\(з файлу\))+$/, '')
    .slice(0, maxLength - FROM_FILE_SUFFIX.length)
    .trimEnd();
  return base + FROM_FILE_SUFFIX;
}
