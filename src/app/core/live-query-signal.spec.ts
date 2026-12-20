import { Injector, runInInjectionContext } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NEVER, Subject, throwError } from 'rxjs';
import { LIVE_QUERY_TIMEOUT_MS, liveQuerySignal } from './live-query-signal';

describe('liveQuerySignal', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const make = <T>(...args: Parameters<typeof liveQuerySignal<T>>) =>
    runInInjectionContext(TestBed.inject(Injector), () => liveQuerySignal<T>(...args));

  it('starts empty and shows each result', () => {
    const source = new Subject<number[]>();
    const query = make(source);
    expect(query.value()).toBeUndefined();
    expect(query.failed()).toBe(false);
    source.next([1]);
    source.next([1, 2]);
    expect(query.value()).toEqual([1, 2]);
    vi.advanceTimersByTime(LIVE_QUERY_TIMEOUT_MS * 2);
    expect(query.failed()).toBe(false);
  });

  it('does not throw when the source errors: it reports a failure and uses the fallback', () => {
    const query = make<string[]>(
      throwError(() => new Error('blocked')),
      { fallback: [] },
    );
    expect(query.failed()).toBe(true);
    expect(() => query.value()).not.toThrow();
    expect(query.value()).toEqual([]);
  });

  it('leaves the value empty after an error when no fallback is given', () => {
    const query = make<string[]>(throwError(() => new Error('blocked')));
    expect(query.failed()).toBe(true);
    expect(query.value()).toBeUndefined();
  });

  it('reports a failure when a silent source gives nothing in time (a blocked upgrade)', () => {
    const query = make(NEVER);
    vi.advanceTimersByTime(LIVE_QUERY_TIMEOUT_MS - 1);
    expect(query.failed()).toBe(false);
    vi.advanceTimersByTime(1);
    expect(query.failed()).toBe(true);
  });

  it('honours a custom timeout', () => {
    const query = make(NEVER, { timeoutMs: 100 });
    vi.advanceTimersByTime(100);
    expect(query.failed()).toBe(true);
  });

  it('still shows a late result and clears the failure', () => {
    const source = new Subject<string[]>();
    const query = make(source);
    vi.advanceTimersByTime(LIVE_QUERY_TIMEOUT_MS);
    expect(query.failed()).toBe(true);
    source.next(['a']);
    expect(query.failed()).toBe(false);
    expect(query.value()).toEqual(['a']);
  });

  it('clears the timeout as soon as the first result arrives', () => {
    const source = new Subject<number>();
    const query = make(source, { fallback: 0 });
    expect(vi.getTimerCount()).toBe(1);
    source.next(3);
    expect(query.value()).toBe(3);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('reports a failure when subscribing to the source throws synchronously', () => {
    const broken = {
      subscribe() {
        throw new Error('blocked');
      },
    };
    const query = make<string[]>(broken as never, { fallback: [] });
    expect(query.failed()).toBe(true);
    expect(query.value()).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('stops listening when the injector is destroyed', () => {
    const source = new Subject<number>();
    const injector = Injector.create({ providers: [], parent: TestBed.inject(Injector) });
    const query = runInInjectionContext(injector, () => liveQuerySignal(source));
    (injector as unknown as { destroy(): void }).destroy();
    expect(source.observed).toBe(false);
    source.next(1);
    expect(query.value()).toBeUndefined();
  });
});
