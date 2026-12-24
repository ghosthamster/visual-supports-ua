import { TestBed } from '@angular/core/testing';
import { KidSession } from '../../features/kid-home/kid-session';
import type { AppDb } from '../db';
import { STORAGE_MANAGER, StorageHealthService } from './storage-health.service';
import { setupTestDb } from './test-db';
import { BoardRepository } from './board-repository';

function manager(overrides: Partial<StorageManager> = {}) {
  return {
    persisted: vi.fn().mockResolvedValue(false),
    persist: vi.fn().mockResolvedValue(true),
    estimate: vi.fn().mockResolvedValue({ usage: 2_500_000, quota: 4_000_000_000 }),
    ...overrides,
  } as StorageManager & {
    persisted: ReturnType<typeof vi.fn>;
    persist: ReturnType<typeof vi.fn>;
    estimate: ReturnType<typeof vi.fn>;
  };
}

describe('StorageHealthService', () => {
  let db: AppDb;
  beforeEach(() => {
    db = setupTestDb();
  });
  afterEach(async () => {
    await db.delete();
  });

  function create(storage: StorageManager | undefined) {
    TestBed.configureTestingModule({
      providers: [{ provide: STORAGE_MANAGER, useValue: storage }],
    });
    return TestBed.inject(StorageHealthService);
  }
  const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

  it('asks the browser to keep the data and remembers the answer', async () => {
    const storage = manager();
    const service = create(storage);
    expect(service.canPersist).toBe(true);
    await expect(service.requestPersistence()).resolves.toBe(true);
    expect(storage.persist).toHaveBeenCalledOnce();
    expect(service.persisted()).toBe(true);
  });

  it('does not ask again once the data is already kept', async () => {
    const storage = manager({ persisted: vi.fn().mockResolvedValue(true) });
    const service = create(storage);
    await service.requestPersistence();
    expect(storage.persist).not.toHaveBeenCalled();
    expect(service.persisted()).toBe(true);
  });

  it('asks once per visit, unless the teacher presses the button again', async () => {
    const storage = manager({ persist: vi.fn().mockResolvedValue(false) });
    const service = create(storage);
    await service.requestPersistence();
    await service.requestPersistence();
    expect(storage.persist).toHaveBeenCalledOnce();
    expect(service.persisted()).toBe(false);
    await service.requestPersistence(true);
    expect(storage.persist).toHaveBeenCalledTimes(2);
  });

  it('reads the space used', async () => {
    const service = create(manager());
    await service.refresh();
    expect(service.usage()).toEqual({ used: 2_500_000, quota: 4_000_000_000 });
  });

  it('never throws when the browser refuses or has no storage manager', async () => {
    const refusing = manager({
      persisted: vi.fn().mockRejectedValue(new Error('no')),
      persist: vi.fn().mockRejectedValue(new Error('no')),
      estimate: vi.fn().mockRejectedValue(new Error('no')),
    });
    const service = create(refusing);
    await expect(service.requestPersistence()).resolves.toBeUndefined();
    await expect(service.refresh()).resolves.toBeUndefined();
    expect(service.persisted()).toBeUndefined();
    expect(service.usage()).toBeUndefined();
  });

  it('does nothing where the browser has no storage manager', async () => {
    const service = create(undefined);
    expect(service.canPersist).toBe(false);
    await expect(service.requestPersistence()).resolves.toBeUndefined();
    service.start();
    await settle();
    expect(service.persisted()).toBeUndefined();
  });

  it('ignores a storage manager without persist() but still reads usage on start-up', async () => {
    const storage = manager({ persist: undefined });
    const service = create(storage);
    expect(service.canPersist).toBe(false);
    await service.requestPersistence();
    expect(storage.persisted).not.toHaveBeenCalled();
    await TestBed.inject(BoardRepository).create('schedule');
    service.start();
    await settle();
    expect(service.usage()).toEqual({ used: 2_500_000, quota: 4_000_000_000 });
  });

  it('coalesces concurrent persist() requests into one browser call', async () => {
    let resolvePersist!: (granted: boolean) => void;
    const storage = manager({
      persist: vi.fn().mockImplementation(
        () =>
          new Promise<boolean>((resolve) => {
            resolvePersist = resolve;
          }),
      ),
    });
    const service = create(storage);
    const first = service.requestPersistence(true);
    const second = service.requestPersistence(true);
    await settle();
    expect(storage.persist).toHaveBeenCalledOnce();
    resolvePersist(true);
    await expect(Promise.all([first, second])).resolves.toEqual([true, true]);
  });

  it('does not ask on start-up while the device holds nothing worth keeping', async () => {
    const storage = manager();
    const service = create(storage);
    service.start();
    // The space used is still shown. It is read last, so nothing was asked before it either.
    await vi.waitFor(() => expect(service.usage()).toBeDefined());
    expect(storage.persist).not.toHaveBeenCalled();
  });

  it('asks on start-up when there is already saved content', async () => {
    const storage = manager();
    const service = create(storage);
    await TestBed.inject(BoardRepository).create('schedule');
    service.start();
    await settle();
    expect(storage.persist).toHaveBeenCalledOnce();
    expect(service.persisted()).toBe(true);
  });

  it('asks nothing by itself during a child session, then again after it', async () => {
    const storage = manager();
    const service = create(storage);
    const session = TestBed.inject(KidSession);
    session.start();
    await TestBed.inject(BoardRepository).create('schedule');
    service.start();
    await vi.waitFor(() => expect(service.usage()).toBeDefined());
    await TestBed.inject(BoardRepository).create('schedule');
    await settle();
    expect(storage.persist).not.toHaveBeenCalled();
    session.end();
    await TestBed.inject(BoardRepository).create('schedule');
    await settle();
    expect(storage.persist).toHaveBeenCalledOnce();
  });

  it('asks as soon as a child session ends when it was open at the start', async () => {
    const storage = manager();
    const service = create(storage);
    const session = TestBed.inject(KidSession);
    await TestBed.inject(BoardRepository).create('schedule');
    session.start();
    service.start();
    TestBed.tick();
    await vi.waitFor(() => expect(service.usage()).toBeDefined());
    expect(storage.persist).not.toHaveBeenCalled();
    session.end();
    TestBed.tick();
    await vi.waitFor(() => expect(storage.persist).toHaveBeenCalledOnce());
    session.start();
    TestBed.tick();
    session.end();
    TestBed.tick();
    await settle();
    expect(storage.persist).toHaveBeenCalledOnce();
  });

  it('asks right after the first thing a teacher saves', async () => {
    const storage = manager();
    const service = create(storage);
    service.start();
    await settle();
    expect(storage.persist).not.toHaveBeenCalled();
    await TestBed.inject(BoardRepository).create('schedule');
    await settle();
    expect(storage.persist).toHaveBeenCalledOnce();
  });

  it('does not count a cached pictogram as saved content, but a photo is', async () => {
    const storage = manager();
    const service = create(storage);
    service.start();
    await settle();
    await db.symbols.add({
      id: 'arasaac:1',
      source: 'arasaac',
      sourceId: '1',
      labelUk: 'м’яч',
      keywords: [],
      attribution: '',
    });
    await settle();
    expect(storage.persist).not.toHaveBeenCalled();
    await db.symbols.add({
      id: 'photo:a',
      source: 'photo',
      sourceId: '',
      labelUk: 'фото',
      keywords: [],
      attribution: '',
    });
    await settle();
    expect(storage.persist).toHaveBeenCalledOnce();
  });
});
