/**
 * When the content of an item was last edited, apart from `updatedAt`, which every write moves: a
 * tick, a token, a choice, the sound button of show mode. A merge of two devices asks who edited
 * last, and a child who ticked a step has not edited anything.
 */
export interface ContentEdit {
  /** The time of the last edit of the content. */
  at: number;
  /**
   * The `updatedAt` this was written with. It counts only while the two are equal: a write that
   * does not know of this field (an older version of the app) moves `updatedAt` alone, and is then
   * taken for an edit. Forgetting it can so never hide an edit.
   */
  revision: number;
}

export interface DatedItem {
  id: string;
  createdAt: number;
  updatedAt: number;
  /** Only after a write that left the content as it was; without it `updatedAt` is the edit. */
  contentEdit?: ContentEdit;
}

/** The time of the last edit of the content. */
export function contentTime({ updatedAt, contentEdit }: DatedItem): number {
  return contentEdit?.revision === updatedAt ? contentEdit.at : updatedAt;
}

/**
 * What is not content, at any depth: who and when, what the child did, how show mode was left, and
 * the choices of the last print.
 */
const NOT_CONTENT = new Set([
  'id',
  'createdAt',
  'updatedAt',
  'contentEdit',
  'done',
  'showMode',
  'sound',
  'printFormat',
  'paperSize',
  'fitSheet',
  'printCopies',
  'printCardMode',
]);

/** The content of an item as text: equal texts mean equal content. */
export function contentKey(item: object, except: readonly string[] = []): string {
  return JSON.stringify(item, (key, value: unknown) => {
    // No caption is stored as an empty text or not at all.
    if (NOT_CONTENT.has(key) || except.includes(key) || value === '') return undefined;
    if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
    return Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)));
  });
}

/** `item` as a new one: its dates are its own. */
export function withoutContentEdit<T extends DatedItem>(item: T): T {
  const copy = { ...item };
  delete copy.contentEdit;
  return copy;
}

/**
 * `next`, about to be stored over `stored`, with its dates. Every write of an item goes through
 * here: it sees by itself whether the content changed.
 */
export function stamped<T extends DatedItem>(stored: T, next: T, now = Date.now()): T {
  const saved = withoutContentEdit(next);
  saved.updatedAt = Math.max(now, stored.updatedAt + 1);
  if (contentKey(stored) === contentKey(next)) {
    saved.contentEdit = { at: contentTime(stored), revision: saved.updatedAt };
  }
  return saved;
}

/**
 * For a change made to many items at once, without opening them. It is newer than the same item
 * untouched on another device, but never than an edit made there.
 */
export function stampedAside<T extends DatedItem>(stored: T, next: T, updatedAt: number): T {
  return { ...next, updatedAt, contentEdit: { at: contentTime(stored) + 1, revision: updatedAt } };
}

/**
 * `incoming`, about to be stored over `stored` by a merge. Its last edit is as old as it was, but the
 * write is a new one here: an open editor or show mode takes only a later `updatedAt` for a change,
 * and a tick made here may be later than the edit in the file.
 */
export function stampedOver<T extends DatedItem>(stored: T, incoming: T): T {
  if (incoming.updatedAt > stored.updatedAt) return incoming;
  const updatedAt = stored.updatedAt + 1;
  return {
    ...incoming,
    updatedAt,
    contentEdit: { at: contentTime(incoming), revision: updatedAt },
  };
}

/** The dates of an item from a file: only a sound `contentEdit` is taken over, field by field. */
export function withSafeContentEdit<T extends DatedItem>(item: T): T {
  const { contentEdit } = item;
  const safe = withoutContentEdit(item);
  if (
    contentEdit &&
    typeof contentEdit === 'object' &&
    Number.isFinite(contentEdit.at) &&
    contentEdit.at <= item.updatedAt &&
    contentEdit.revision === item.updatedAt
  ) {
    safe.contentEdit = { at: contentEdit.at, revision: contentEdit.revision };
  }
  return safe;
}
