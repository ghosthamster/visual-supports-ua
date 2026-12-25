import { Location } from '@angular/common';
import { provideLocationMocks } from '@angular/common/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { clearAppStorage } from './app-storage';
import { keptFilters, ListFilterMemory } from './list-filters';

describe('ListFilterMemory', () => {
  let state: Record<string, unknown> | undefined;
  let navigating: boolean;
  let memory: ListFilterMemory;
  let location: Location;

  beforeEach(() => {
    localStorage.clear();
    state = undefined;
    navigating = true;
    TestBed.configureTestingModule({
      providers: [
        provideLocationMocks(),
        {
          provide: Router,
          useValue: {
            currentNavigation: () => (navigating ? { extras: { state } } : null),
          },
        },
      ],
    });
    memory = TestBed.inject(ListFilterMemory);
    location = TestBed.inject(Location);
  });

  it('gives back the filters of the same entry only, and leaves the address alone', () => {
    location.replaceState('/', '', { other: 1 });
    memory.keep({ query: 'Марко', profileId: 'c1', type: '' });
    expect(location.path(true)).toBe('/');
    state = location.getState() as Record<string, unknown>;
    expect(state['other']).toBe(1);
    expect(memory.kept()).toEqual({ query: 'Марко', profileId: 'c1' });
    state = undefined;
    expect(memory.kept()).toEqual({});
  });

  it('does not read what was kept before «Видалити всі дані», also after a new search', () => {
    vi.useFakeTimers({ now: 1000 });
    const old = memory.state({ query: 'Марко' });
    clearAppStorage();
    state = old;
    expect(memory.kept()).toEqual({});
    vi.setSystemTime(2000);
    const next = memory.state({ query: 'ранок' });
    expect(memory.kept()).toEqual({});
    state = next;
    expect(memory.kept()).toEqual({ query: 'ранок' });
    vi.useRealTimers();
  });

  it('keeps nothing for a list without filters, and ignores values of another kind', () => {
    expect(memory.state({ query: '', profileId: '' })).toEqual({ listFilters: undefined });
    expect(localStorage).toHaveLength(0);
    state = memory.state({ query: 'ранок' });
    (state['listFilters'] as Record<string, unknown>)['type'] = 5;
    expect(memory.kept()).toEqual({ query: 'ранок' });
  });

  it('keptFilters starts from what was kept, and keeps a change after a pause or at once', () => {
    vi.useFakeTimers();
    state = memory.state({ query: 'ранок' });
    const query = signal('');
    const filters = TestBed.runInInjectionContext(() => {
      const kept = keptFilters();
      query.set(kept.kept.query ?? '');
      kept.follow(() => ({ query: query() }));
      return kept;
    });
    const stored = () => {
      navigating = true;
      state = location.getState() as Record<string, unknown> | undefined;
      const kept = memory.kept();
      navigating = false;
      return kept.query;
    };
    navigating = false;
    const replace = vi.spyOn(location, 'replaceState');
    TestBed.tick();
    vi.runAllTimers();
    expect(query()).toBe('ранок');
    expect(replace).not.toHaveBeenCalled();

    query.set('вечір');
    TestBed.tick();
    expect(replace).not.toHaveBeenCalled();
    vi.runAllTimers();
    expect(stored()).toBe('вечір');

    query.set('день');
    filters.save();
    expect(stored()).toBe('день');

    // The page is being left: its history entry is not the current one any more.
    navigating = true;
    query.set('ніч');
    filters.save();
    expect(stored()).toBe('день');
    vi.useRealTimers();
  });
});
