/**
 * Turns the errors that saving to the browser's database can raise into messages a teacher can act
 * on. Dexie wraps the original DOM error (`QuotaExceededError`, `InvalidStateError`, …) in its own
 * error and keeps the original on `inner`, so every check here walks that chain instead of
 * trusting `error.name` of the outer error.
 */

export type StorageErrorKind = 'quota' | 'unavailable' | 'no-files';

export const STORAGE_FULL_MESSAGE =
  'На пристрої закінчилося місце. Видаліть непотрібні фото або записи голосу, ' +
  'або збережіть резервну копію й звільніть місце, а потім спробуйте ще раз.';

export const STORAGE_UNAVAILABLE_MESSAGE =
  'Сховище браузера зараз недоступне. Закрийте інші вкладки із цим застосунком і оновіть ' +
  'сторінку. У приватному режимі браузера дані не зберігаються.';

export const STORAGE_NO_FILES_MESSAGE =
  'У приватному режимі цей браузер не зберігає фото, картинки й записи голосу. ' +
  'Відкрийте застосунок у звичайному вікні.';

/** WebKit (Safari) in private browsing: text can be stored, a Blob cannot. */
const NO_FILES = /preparing Blob\/File data/i;

const QUOTA_NAMES = new Set(['QuotaExceededError', 'NS_ERROR_DOM_QUOTA_REACHED']);
const UNAVAILABLE_NAMES = new Set([
  'DatabaseClosedError',
  'OpenFailedError',
  'VersionError',
  'UpgradeError',
  'MissingAPIError',
  'InvalidStateError',
  'SecurityError',
]);

/** The error itself plus everything it wraps (`inner`, `cause`, and failures of a bulk write). */
function chain(error: unknown): unknown[] {
  const seen = new Set<unknown>();
  const out: unknown[] = [];
  const visit = (value: unknown): void => {
    if (!value || typeof value !== 'object' || seen.has(value) || out.length > 20) return;
    seen.add(value);
    out.push(value);
    const { inner, cause, failures } = value as {
      inner?: unknown;
      cause?: unknown;
      failures?: unknown;
    };
    visit(inner);
    visit(cause);
    if (Array.isArray(failures)) failures.slice(0, 5).forEach(visit);
  };
  visit(error);
  return out;
}

function nameOf(value: unknown): string {
  const name = (value as { name?: unknown } | null)?.name;
  return typeof name === 'string' ? name : '';
}

/** What kind of storage problem `error` is, or undefined when it is something else. */
export function storageErrorKind(error: unknown): StorageErrorKind | undefined {
  const errors = chain(error);
  // The legacy DOMException codes 22 and 1014 are the quota error in older browsers.
  const quota = errors.some((value) => {
    const code = (value as { code?: unknown }).code;
    return QUOTA_NAMES.has(nameOf(value)) || code === 22 || code === 1014;
  });
  if (quota) return 'quota';
  if (errors.some((value) => NO_FILES.test(String((value as { message?: unknown }).message)))) {
    return 'no-files';
  }
  return errors.some((value) => UNAVAILABLE_NAMES.has(nameOf(value))) ? 'unavailable' : undefined;
}

/** An actionable Ukrainian message for a storage error, or undefined for any other error. */
export function storageErrorMessage(error: unknown): string | undefined {
  switch (storageErrorKind(error)) {
    case 'quota':
      return STORAGE_FULL_MESSAGE;
    case 'unavailable':
      return STORAGE_UNAVAILABLE_MESSAGE;
    case 'no-files':
      return STORAGE_NO_FILES_MESSAGE;
    default:
      return undefined;
  }
}

/** True when the message is written for the teacher (it holds Ukrainian letters). */
function readable(message: string): boolean {
  return /[а-яіїєґ]/i.test(message);
}

/**
 * The text to show when saving failed: the storage advice for a full or unavailable database, the
 * message of an error the app threw on purpose (those are already Ukrainian), otherwise `fallback`.
 */
export function saveErrorMessage(error: unknown, fallback: string): string {
  const storage = storageErrorMessage(error);
  if (storage) return storage;
  return error instanceof Error && error.name === 'Error' && readable(error.message)
    ? error.message
    : fallback;
}

/**
 * Runs a database write; a storage error leaves it as a plain `Error` that carries the advice (and
 * the original as `cause`), so any caller that shows `error.message` is already helpful.
 */
export async function withStorageAdvice<T>(write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (error) {
    const advice = storageErrorMessage(error);
    if (advice) throw new Error(advice, { cause: error });
    throw error;
  }
}
