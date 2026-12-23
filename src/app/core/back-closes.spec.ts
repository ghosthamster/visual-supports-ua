import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NavigationStart, Router } from '@angular/router';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { backCloses } from './back-closes';

describe('backCloses', () => {
  let entries: unknown[];
  let at: number;
  const pop = () => window.dispatchEvent(new PopStateEvent('popstate'));
  /** The browser's Back: the entry changes, then the page hears of it. */
  const back = () => {
    at--;
    pop();
  };

  beforeEach(() => {
    entries = [{ navigationId: 3 }];
    at = 0;
    vi.spyOn(history, 'state', 'get').mockImplementation(() => entries[at]);
    vi.spyOn(history, 'pushState').mockImplementation((state) => {
      entries = [...entries.slice(0, ++at), state];
    });
    vi.spyOn(history, 'back').mockImplementation(() => undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  function view(initial = false) {
    const open = signal(initial);
    const close = vi.fn(() => open.set(false));
    TestBed.runInInjectionContext(() => backCloses(open, close));
    const set = (value: boolean) => {
      open.set(value);
      TestBed.tick();
    };
    TestBed.tick();
    return { open, close, set };
  }

  it('closes the view on Back and keeps the router state in the added entry', () => {
    const { open, close, set } = view();
    expect(entries).toHaveLength(1);
    set(true);
    expect(entries).toEqual([{ navigationId: 3 }, { navigationId: 3, fullScreenView: true }]);
    back();
    TestBed.tick();
    expect(close).toHaveBeenCalledTimes(1);
    expect(open()).toBe(false);
    expect(history.back).not.toHaveBeenCalled();
  });

  it('takes the entry out when the view closes another way', () => {
    const { close, set } = view();
    set(true);
    set(false);
    expect(history.back).toHaveBeenCalledTimes(1);
    back();
    expect(close).not.toHaveBeenCalled();
    expect(at).toBe(0);
  });

  it('survives a quick restart before the browser has gone back', () => {
    const { open, close, set } = view();
    set(true);
    set(false);
    set(true);
    back();
    expect(open()).toBe(true);
    expect(close).not.toHaveBeenCalled();
    expect(at).toBe(1);
    back();
    expect(open()).toBe(false);
  });

  it('steps over a leftover entry after a reload or on Forward, without opening', () => {
    entries = [{ navigationId: 3 }, { navigationId: 3, fullScreenView: true }];
    at = 1;
    const { open } = view();
    expect(history.back).toHaveBeenCalledTimes(1);
    back();
    at = 1;
    pop();
    expect(history.back).toHaveBeenCalledTimes(2);
    expect(open()).toBe(false);
  });

  it('stops listening with its page', () => {
    const { close, set } = view();
    set(true);
    TestBed.resetTestingModule();
    back();
    expect(close).not.toHaveBeenCalled();
  });

  it.each(['before the step', 'before the step, page gone', 'before the router answers'])(
    'keeps a link followed %s',
    (when) => {
      vi.useFakeTimers();
      try {
        const events = new Subject<unknown>();
        const navigateByUrl = vi.fn(() => Promise.resolve(true));
        TestBed.configureTestingModule({
          providers: [{ provide: Router, useValue: { events, navigateByUrl, navigated: false } }],
        });
        const { set } = view();
        set(true);
        set(false);
        if (when === 'before the router answers') back();
        events.next(new NavigationStart(4, '/settings', 'imperative'));
        if (when === 'before the step, page gone') TestBed.resetTestingModule();
        if (when !== 'before the router answers') back();
        vi.runAllTimers();
        expect(navigateByUrl).toHaveBeenCalledExactlyOnceWith('/settings', {
          onSameUrlNavigation: 'reload',
        });
        pop();
        vi.runAllTimers();
        expect(navigateByUrl).toHaveBeenCalledOnce();
      } finally {
        vi.useRealTimers();
      }
    },
  );
});
