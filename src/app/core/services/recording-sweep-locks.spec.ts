import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppDb } from '../db';
import { FakeLockManager } from '../testing/fake-locks';
import { audioBlob } from '../testing/seed';
import { SWEEP_LOCK_NAME, sweepIfOnlyTab } from './only-tab';
import { RecordingRepository } from './recording-repository';
import { setupTestDb } from './test-db';

/**
 * The start-up sweep may only delete a clip while no other tab can hold it in memory (a scale
 * editor keeps the levels it cut off). Every tab holds a shared Web Lock for its lifetime; the
 * sweep runs only under an exclusive one that is available at once, so only while this is the only
 * open tab. `FakeLockManager` plays the browser's `navigator.locks` for several tabs at once.
 */
describe('start-up sweep and the tabs that are open', () => {
  let db: AppDb;
  let locks: FakeLockManager;

  beforeEach(() => {
    db = setupTestDb();
    locks = new FakeLockManager();
  });
  afterEach(async () => {
    Reflect.deleteProperty(navigator, 'locks');
    vi.restoreAllMocks();
    await db.delete();
  });

  /** One more open tab of the app: its own service, the same database and the same locks. */
  const openTab = () => TestBed.runInInjectionContext(() => new RecordingRepository());

  /** What `app.config.ts` does when that tab starts. */
  const start = (tab: RecordingRepository, manager: FakeLockManager | undefined) =>
    sweepIfOnlyTab(async () => () => tab.sweepOrphans(), manager as LockManager | undefined);

  /** A clip that nothing uses and that is old enough to be swept. */
  async function oldOrphan(tab: RecordingRepository) {
    const id = await tab.add(audioBlob(1500, Math.floor(Math.random() * 200)), 1000);
    await db.recordings.update(id, { createdAt: 1 });
    return id;
  }

  const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
  const state = async () => {
    const { held, pending } = await locks.query();
    return {
      held: held.map((lock) => lock.mode),
      pending: pending.map((lock) => lock.mode),
    };
  };

  it('names one lock for all tabs', () => {
    expect(SWEEP_LOCK_NAME).toBe('vs-ua-recording-sweep-tabs');
  });

  it('sweeps when it is the only tab, then holds a shared lock for as long as it lives', async () => {
    const tab = openTab();
    const orphan = await oldOrphan(tab);

    start(tab, locks);
    await vi.waitFor(async () => expect(await db.recordings.get(orphan)).toBeUndefined());
    await settle();

    expect(await state()).toEqual({ held: ['shared'], pending: [] });
  });

  it('does not wait for the sweep: the start-up call returns at once', async () => {
    const tab = openTab();
    let finish!: () => void;
    vi.spyOn(tab, 'sweepOrphans').mockReturnValue(
      new Promise((resolve) => (finish = () => resolve([]))),
    );

    const returned = start(tab, locks);

    expect(returned).toBeUndefined();
    await vi.waitFor(async () => expect((await state()).held).toEqual(['exclusive']));
    finish();
    await vi.waitFor(async () => expect((await state()).held).toEqual(['shared']));
  });

  it('does not sweep when another tab is already open', async () => {
    const first = openTab();
    start(first, locks);
    await settle();
    // The first tab's editor holds a clip that is not saved anywhere yet.
    const held = await oldOrphan(first);

    const second = openTab();
    const sweep = vi.spyOn(second, 'sweepOrphans');
    start(second, locks);
    await settle();

    expect(sweep).not.toHaveBeenCalled();
    expect(await db.recordings.get(held)).toBeDefined();
    // Both tabs are counted as open from now on.
    expect(await state()).toEqual({ held: ['shared', 'shared'], pending: [] });
  });

  it('of two tabs started together only one sweeps, and neither leaves a gap for a third', async () => {
    const first = openTab();
    const second = openTab();
    const third = openTab();
    let finish!: () => void;
    const firstSweep = vi
      .spyOn(first, 'sweepOrphans')
      .mockReturnValue(new Promise((resolve) => (finish = () => resolve([]))));
    const secondSweep = vi.spyOn(second, 'sweepOrphans');
    const thirdSweep = vi.spyOn(third, 'sweepOrphans');

    start(first, locks);
    start(second, locks);
    // Both tabs queue their shared lock behind the sweep's exclusive one.
    await vi.waitFor(async () =>
      expect(await state()).toEqual({ held: ['exclusive'], pending: ['shared', 'shared'] }),
    );
    // A tab that opens now, in the middle of the sweep, finds the lock taken.
    start(third, locks);
    await settle();
    expect(thirdSweep).not.toHaveBeenCalled();

    finish();
    await vi.waitFor(async () =>
      expect(await state()).toEqual({ held: ['shared', 'shared', 'shared'], pending: [] }),
    );
    expect(firstSweep).toHaveBeenCalledOnce();
    expect(secondSweep).not.toHaveBeenCalled();
    expect(thirdSweep).not.toHaveBeenCalled();
  });

  it('never sweeps, and holds nothing, where Web Locks are missing', async () => {
    const tab = openTab();
    const orphan = await oldOrphan(tab);
    const sweep = vi.spyOn(tab, 'sweepOrphans');

    expect(() => start(tab, undefined)).not.toThrow();
    await settle();

    expect(sweep).not.toHaveBeenCalled();
    expect(await db.recordings.get(orphan)).toBeDefined();
    expect(await state()).toEqual({ held: [], pending: [] });
  });

  it('uses navigator.locks by default', async () => {
    Object.defineProperty(navigator, 'locks', { value: locks, configurable: true });
    const tab = openTab();
    const orphan = await oldOrphan(tab);

    sweepIfOnlyTab(async () => () => tab.sweepOrphans());

    await vi.waitFor(async () => expect(await db.recordings.get(orphan)).toBeUndefined());
  });

  it('is only housekeeping: a failing sweep is swallowed and the tab still counts as open', async () => {
    const tab = openTab();
    vi.spyOn(tab, 'sweepOrphans').mockRejectedValue(new Error('db closed'));

    start(tab, locks);
    await vi.waitFor(async () => expect(await state()).toEqual({ held: ['shared'], pending: [] }));

    const other = openTab();
    const sweep = vi.spyOn(other, 'sweepOrphans');
    start(other, locks);
    await settle();
    expect(sweep).not.toHaveBeenCalled();
  });

  it('counts the tab as open even when the code of the sweep never arrives', async () => {
    const first = openTab();
    sweepIfOnlyTab(() => Promise.reject(new Error('chunk')), locks as never);
    await vi.waitFor(async () => expect(await state()).toEqual({ held: ['shared'], pending: [] }));
    // Its editor holds a clip that is not saved anywhere yet.
    const held = await oldOrphan(first);

    start(openTab(), locks);
    await settle();

    expect(await db.recordings.get(held)).toBeDefined();
  });

  it('calls the sweep off when another tab opened while its code was loading', async () => {
    const first = openTab();
    let arrive!: () => void;
    const code = new Promise<void>((resolve) => (arrive = resolve));
    sweepIfOnlyTab(async () => {
      await code;
      return () => first.sweepOrphans();
    }, locks as never);
    await vi.waitFor(async () => expect((await state()).held).toEqual(['exclusive']));

    const second = openTab();
    start(second, locks);
    await settle();
    const held = await oldOrphan(second);
    arrive();

    await vi.waitFor(async () =>
      expect(await state()).toEqual({ held: ['shared', 'shared'], pending: [] }),
    );
    expect(await db.recordings.get(held)).toBeDefined();
  });

  it('survives a lock manager that refuses the request', async () => {
    const tab = openTab();
    const broken = { request: () => Promise.reject(new DOMException('no', 'SecurityError')) };
    const sweep = vi.spyOn(tab, 'sweepOrphans');

    expect(() => start(tab, broken as never)).not.toThrow();
    await settle();

    expect(sweep).not.toHaveBeenCalled();
  });
});

/**
 * The tab that runs the sweep may also have an editor open before the sweep's first read: the
 * scale editor keeps the levels it cut off, with their clips, only in memory. Those clips are old
 * and unused as far as the database knows, so the editor has to say it holds them.
 */
describe('clips an editor of this tab still holds', () => {
  let db: AppDb;
  let recordings: RecordingRepository;
  beforeEach(() => {
    db = setupTestDb();
    recordings = TestBed.inject(RecordingRepository);
  });
  afterEach(async () => {
    await db.delete();
  });
  const later = () => Date.now() + 25 * 60 * 60 * 1000;

  it('are skipped by the sweep until the editor lets go of them', async () => {
    const held = await recordings.add(audioBlob(1500, 1), 1000);
    const other = await recordings.add(audioBlob(1500, 2), 1000);
    const editor = {};

    recordings.protectClips(editor, [held, undefined]);
    expect(await recordings.sweepOrphans(later())).toEqual([other]);
    expect(await recordings.get(held)).toBeDefined();

    recordings.protectClips(editor, []);
    expect(await recordings.sweepOrphans(later())).toEqual([held]);
  });

  it('are held per editor: letting go of one editor keeps what another still holds', async () => {
    const [a, b] = [
      await recordings.add(audioBlob(1500, 1), 1000),
      await recordings.add(audioBlob(1500, 2), 1000),
    ];
    const first = {};
    const second = {};
    recordings.protectClips(first, [a]);
    recordings.protectClips(second, [b]);
    recordings.protectClips(first, []);
    expect(await recordings.sweepOrphans(later())).toEqual([a]);
    expect(await recordings.get(b)).toBeDefined();
  });
});
