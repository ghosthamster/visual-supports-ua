import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { announceDataCleared } from '../data-cleared';
import { RemovalStatus } from './removal-status';

describe('RemovalStatus', () => {
  afterEach(() => vi.useRealTimers());

  /** A page that has claimed the status line; `destroy()` is the route leaving it. */
  function page(status: RemovalStatus) {
    const callbacks: (() => void)[] = [];
    const destroyRef = { onDestroy: (cb: () => void) => void callbacks.push(cb) };
    status.claim(destroyRef as never);
    return { destroy: () => callbacks.forEach((cb) => cb()) };
  }

  it('publishes a message for the page that started the delete', async () => {
    vi.useFakeTimers();
    const status = TestBed.inject(RemovalStatus);
    page(status);
    status.announce('Дошку видалено.', status.owner());
    await vi.advanceTimersByTimeAsync(100);
    expect(status.message()).toBe('Дошку видалено.');
  });

  it('drops a late message when the originating page has been left', async () => {
    vi.useFakeTimers();
    const status = TestBed.inject(RemovalStatus);
    const first = page(status);
    const owner = status.owner(); // taken when the delete starts
    first.destroy();
    page(status); // another page now shows its own status line
    status.announce('Дошку видалено.', owner);
    await vi.advanceTimersByTimeAsync(100);
    expect(status.message()).toBe('');
  });

  it('drops a late message when no page is showing a status line any more', async () => {
    vi.useFakeTimers();
    const status = TestBed.inject(RemovalStatus);
    const first = page(status);
    const owner = status.owner();
    first.destroy();
    status.announce('Дошку видалено.', owner);
    await vi.advanceTimersByTimeAsync(100);
    expect(status.message()).toBe('');
  });

  it('offers to undo only the last delete, and only on its own page', () => {
    const status = TestBed.inject(RemovalStatus);
    const first = page(status);
    const undo = async () => true;
    status.announce('Дошку видалено.', status.owner(), undo);
    expect(status.undo()).toBe(undo);
    // Such as an item that another tab had deleted already.
    status.announce('Іншу дошку видалено.', status.owner());
    expect(status.undo()).toBeUndefined();
    status.announce('Дошку видалено.', status.owner(), undo);
    first.destroy();
    expect(status.undo()).toBeUndefined();
  });

  it('keeps the offer, and says what it brings back, when a copy is made', async () => {
    vi.useFakeTimers();
    const status = TestBed.inject(RemovalStatus);
    const first = page(status);
    const owner = status.owner();
    const undo = async () => true;
    const said = async () => (await vi.advanceTimersByTimeAsync(100), status.message());
    status.note('Копію дошки «Б» створено.', owner);
    expect(await said()).toBe('Копію дошки «Б» створено.');
    status.announce('Дошку «А» видалено.', owner, undo);
    status.note('Копію дошки «Б» створено.', owner);
    status.note('Копію дошки «В» створено.', owner);
    expect(status.undo()).toBe(undo);
    expect(await said()).toBe('Копію дошки «В» створено. Дошку «А» видалено.');
    status.announce('Дошку повернуто.', owner);
    status.note('Копію дошки «Б» створено.', owner);
    expect(await said()).toBe('Копію дошки «Б» створено.');
    first.destroy();
    status.note('Копію дошки «Б» створено.', owner);
    expect(await said()).toBe('');
  });

  it('forgets a deleted board when another tab deletes all data', async () => {
    const status = TestBed.inject(RemovalStatus);
    const first = page(status);
    status.announce('Дошку видалено.', status.owner(), async () => true);
    announceDataCleared();
    await vi.waitFor(() => expect(status.undo()).toBeUndefined());
    first.destroy();
  });

  it('changes the text again for an identical message (clear, then set)', async () => {
    vi.useFakeTimers();
    const status = TestBed.inject(RemovalStatus);
    page(status);
    const seen: string[] = [];
    const owner = status.owner();
    status.announce('Дошку «А» видалено.', owner);
    await vi.advanceTimersByTimeAsync(100);
    seen.push(status.message());
    status.announce('Дошку «А» видалено.', owner);
    seen.push(status.message()); // cleared at once
    await vi.advanceTimersByTimeAsync(100);
    seen.push(status.message());
    expect(seen).toEqual(['Дошку «А» видалено.', '', 'Дошку «А» видалено.']);
  });
});
