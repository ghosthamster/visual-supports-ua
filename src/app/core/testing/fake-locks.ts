/**
 * Test-only stand-in for `navigator.locks` (the Web Locks API), shared by every «tab» of a test
 * that hands it to its own service. It keeps what the sweep relies on and nothing more:
 *
 * - requests for one name are served strictly in order; an exclusive request waits for every
 *   earlier one, a shared request waits for a held or earlier exclusive one;
 * - `ifAvailable` calls back with `null` at once (in a later task) when the lock cannot be granted
 *   right now, and never waits;
 * - a lock is held until the promise its callback returned settles.
 *
 * It needs no test-runner globals so the app's type check can compile this file.
 */
export type FakeLockMode = 'exclusive' | 'shared';

export interface FakeLockOptions {
  mode?: FakeLockMode;
  ifAvailable?: boolean;
}

export interface FakeLock {
  name: string;
  mode: FakeLockMode;
}

interface Pending {
  name: string;
  mode: FakeLockMode;
  grant: () => void;
}

export class FakeLockManager {
  private readonly held: FakeLock[] = [];
  private readonly queue: Pending[] = [];

  request<T>(name: string, callback: (lock: FakeLock | null) => T | Promise<T>): Promise<T>;
  request<T>(
    name: string,
    options: FakeLockOptions,
    callback: (lock: FakeLock | null) => T | Promise<T>,
  ): Promise<T>;
  request<T>(
    name: string,
    first: FakeLockOptions | ((lock: FakeLock | null) => T | Promise<T>),
    second?: (lock: FakeLock | null) => T | Promise<T>,
  ): Promise<T> {
    const options = typeof first === 'function' ? {} : first;
    const callback = typeof first === 'function' ? first : second!;
    const mode = options.mode ?? 'exclusive';
    return new Promise<T>((resolve, reject) => {
      const run = (lock: FakeLock | null) => {
        // The callback runs in a later task, never inside the request call itself.
        setTimeout(() => {
          let result: T | Promise<T>;
          try {
            result = callback(lock);
          } catch (error) {
            this.release(lock);
            reject(error);
            return;
          }
          Promise.resolve(result).then(
            (value) => {
              this.release(lock);
              resolve(value);
            },
            (error) => {
              this.release(lock);
              reject(error);
            },
          );
        }, 0);
      };
      const pending: Pending = {
        name,
        mode,
        grant: () => {
          const lock = { name, mode };
          this.held.push(lock);
          run(lock);
        },
      };
      if (options.ifAvailable && !this.grantable(pending, true)) {
        run(null);
        return;
      }
      this.queue.push(pending);
      this.process();
    });
  }

  /** What is held and what waits, like `navigator.locks.query()`. */
  query(): Promise<{ held: FakeLock[]; pending: FakeLock[] }> {
    return Promise.resolve({
      held: this.held.map((lock) => ({ ...lock })),
      pending: this.queue.map(({ name, mode }) => ({ name, mode })),
    });
  }

  private release(lock: FakeLock | null): void {
    if (!lock) return;
    this.held.splice(this.held.indexOf(lock), 1);
    this.process();
  }

  private grantable(request: Pending, isNew = false): boolean {
    const held = this.held.filter((lock) => lock.name === request.name);
    const earlier = (isNew ? this.queue : this.queue.slice(0, this.queue.indexOf(request))).filter(
      (other) => other.name === request.name,
    );
    if (request.mode === 'exclusive') return !held.length && !earlier.length;
    return (
      !held.some((lock) => lock.mode === 'exclusive') &&
      !earlier.some((other) => other.mode === 'exclusive')
    );
  }

  private process(): void {
    for (const request of [...this.queue]) {
      if (!this.grantable(request)) continue;
      this.queue.splice(this.queue.indexOf(request), 1);
      request.grant();
    }
  }
}
