import { signal } from '@angular/core';
import { savedFirst } from './saved-first';

describe('savedFirst', () => {
  it('stays false while nothing is saved, then stays true once something was', () => {
    const list = signal<string[] | undefined>(undefined);
    const first = savedFirst(list);
    expect(first()).toBe(false);
    list.set([]);
    expect(first()).toBe(false);
    list.set(['a']);
    expect(first()).toBe(true);
    list.set([]);
    expect(first()).toBe(true);
  });
});
