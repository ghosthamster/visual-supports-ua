import {
  saveErrorMessage,
  STORAGE_FULL_MESSAGE,
  STORAGE_UNAVAILABLE_MESSAGE,
  storageErrorKind,
  storageErrorMessage,
  withStorageAdvice,
} from './storage-errors';

/** What Dexie throws: its own error with the DOM error on `inner`. */
function dexieError(name: string, inner?: unknown) {
  return Object.assign(new Error(`${name}: failed`), { name, inner });
}

describe('storage errors', () => {
  const quota = new DOMException('full', 'QuotaExceededError');

  it('recognises a quota error raised directly', () => {
    expect(storageErrorKind(quota)).toBe('quota');
    expect(storageErrorMessage(quota)).toBe(STORAGE_FULL_MESSAGE);
  });

  it("recognises Dexie's wrapped quota error, whatever the outer name is", () => {
    expect(storageErrorKind(dexieError('QuotaExceededError'))).toBe('quota');
    expect(storageErrorKind(dexieError('AbortError', quota))).toBe('quota');
    expect(storageErrorKind(dexieError('UnknownError', dexieError('AbortError', quota)))).toBe(
      'quota',
    );
  });

  it('recognises a quota error inside a bulk write and behind `cause`', () => {
    const bulk = Object.assign(new Error('bulk'), { name: 'BulkError', failures: [quota] });
    expect(storageErrorKind(bulk)).toBe('quota');
    expect(storageErrorKind(new Error('x', { cause: quota }))).toBe('quota');
  });

  it('recognises the legacy and Firefox quota errors', () => {
    expect(storageErrorKind({ name: 'NS_ERROR_DOM_QUOTA_REACHED' })).toBe('quota');
    expect(storageErrorKind({ name: 'Whatever', code: 22 })).toBe('quota');
    expect(storageErrorKind({ name: 'Whatever', code: 1014 })).toBe('quota');
  });

  it('recognises a closed or blocked database', () => {
    for (const name of [
      'DatabaseClosedError',
      'OpenFailedError',
      'VersionError',
      'InvalidStateError',
    ]) {
      expect(storageErrorKind(dexieError(name))).toBe('unavailable');
    }
    expect(storageErrorMessage(dexieError('DatabaseClosedError'))).toBe(
      STORAGE_UNAVAILABLE_MESSAGE,
    );
  });

  it('prefers the quota advice when both kinds are in one chain', () => {
    expect(storageErrorKind(dexieError('DatabaseClosedError', quota))).toBe('quota');
  });

  it("recognises Safari's private browsing, which stores no pictures or recordings", () => {
    const raw = new DOMException(
      'Error preparing Blob/File data to be stored in object store',
      'UnknownError',
    );
    expect(storageErrorKind(raw)).toBe('no-files');
    expect(storageErrorKind(Object.assign(new Error('x'), { inner: raw }))).toBe('no-files');
    expect(storageErrorMessage(raw)).toContain('У приватному режимі');
  });

  it('leaves other errors alone', () => {
    for (const other of [new Error('x'), new TypeError('x'), 'text', null, undefined, 5, {}]) {
      expect(storageErrorKind(other)).toBeUndefined();
      expect(storageErrorMessage(other)).toBeUndefined();
    }
  });

  it('survives a cyclic error chain', () => {
    const loop: { name: string; inner?: unknown } = { name: 'Loop' };
    loop.inner = loop;
    expect(storageErrorKind(loop)).toBeUndefined();
  });

  describe('saveErrorMessage', () => {
    const fallback = 'Не вдалося зберегти.';

    it('gives storage advice for Dexie errors that `name === "Error"` would miss', () => {
      expect(saveErrorMessage(dexieError('QuotaExceededError', quota), fallback)).toBe(
        STORAGE_FULL_MESSAGE,
      );
      expect(saveErrorMessage(dexieError('DatabaseClosedError'), fallback)).toBe(
        STORAGE_UNAVAILABLE_MESSAGE,
      );
    });

    it('passes on the Ukrainian message of an error the app threw on purpose', () => {
      expect(saveErrorMessage(new Error('Назва задовга.'), fallback)).toBe('Назва задовга.');
    });

    it('hides English or empty messages and unknown values', () => {
      expect(saveErrorMessage(new Error('boom'), fallback)).toBe(fallback);
      expect(saveErrorMessage(new TypeError('Помилка'), fallback)).toBe(fallback);
      expect(saveErrorMessage('Помилка', fallback)).toBe(fallback);
      expect(saveErrorMessage(undefined, fallback)).toBe(fallback);
    });
  });

  describe('withStorageAdvice', () => {
    it('returns the result of a write that works', async () => {
      await expect(withStorageAdvice(async () => 7)).resolves.toBe(7);
    });

    it('turns a storage error into an error that carries the advice', async () => {
      const failure = dexieError('QuotaExceededError', quota);
      const error = await withStorageAdvice(() => Promise.reject(failure)).catch((e) => e);
      expect(error).toBeInstanceOf(Error);
      expect(error.message).toBe(STORAGE_FULL_MESSAGE);
      expect(error.cause).toBe(failure);
    });

    it('rethrows anything else untouched', async () => {
      const failure = new Error('other');
      await expect(withStorageAdvice(() => Promise.reject(failure))).rejects.toBe(failure);
    });
  });
});
