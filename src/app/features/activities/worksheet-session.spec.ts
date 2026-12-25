import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { announceDataCleared } from '../../core/data-cleared';
import type { AppDb } from '../../core/db';
import { setupTestDb } from '../../core/services/test-db';
import { WorksheetRepository } from '../../core/services/worksheet-repository';
import type { Worksheet } from '../../core/worksheet';
import { contentOf, loadConfig } from './activity-config';
import { WorksheetSession } from './worksheet-session';

describe('WorksheetSession', () => {
  let db: AppDb;
  let repo: WorksheetRepository;
  let session: WorksheetSession;
  let sheet: Worksheet;
  const draft = contentOf(loadConfig(null));
  const titles = async () => (await repo.list()).map(({ title }) => title).sort();
  const type = (title: string) => session.change({ ...draft, title });
  const inOtherTab = async (title: string) => {
    const stored = (await repo.get(sheet.id))!;
    await repo.save(sheet.id, { ...stored, title }, stored.updatedAt);
  };

  beforeEach(async () => {
    db = setupTestDb();
    TestBed.configureTestingModule({ providers: [WorksheetSession] });
    repo = TestBed.inject(WorksheetRepository);
    session = TestBed.inject(WorksheetSession);
    sheet = await repo.create({ ...draft, title: 'Перша' });
    session.open(sheet.id);
    await vi.waitFor(() => expect(session.loaded()).toEqual(sheet));
    type('Перша');
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
    await db.delete();
  });

  it('opening writes nothing; a change is stored by itself and does not start the page again', async () => {
    const save = vi.spyOn(repo, 'save');
    const { loaded } = session;
    await session.flush();
    expect(save).not.toHaveBeenCalled();
    const opened = loaded();
    type('Друга');
    expect(session.status()).toBe('saving');
    await vi.waitFor(async () => expect(await titles()).toEqual(['Друга']));
    await vi.waitFor(() => expect(session.status()).toBe('saved'));
    type('Третя');
    expect(await session.canLeave()).toBe(true);
    expect(await titles()).toEqual(['Третя']);
    expect(loaded()).toBe(opened);
  });

  it('an empty title keeps the stored one, the rest is saved, and leaving asks', async () => {
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
    session.change({ ...draft, title: ' ', pictures: ['word:кіт'] });
    expect(await session.canLeave()).toBe(false);
    expect(ask).toHaveBeenCalledOnce();
    expect(await repo.get(sheet.id)).toMatchObject({ title: 'Перша', pictures: ['word:кіт'] });
  });

  it('takes over a change from another tab', async () => {
    await inOtherTab('Там');
    await vi.waitFor(() => expect(session.loaded()?.title).toBe('Там'));
    expect(session.status()).toBe('saved');
  });

  it('keeps both versions when both tabs have changed it', async () => {
    type('Тут');
    await inOtherTab('Там');
    await vi.waitFor(() => expect(session.status()).toBe('conflict'));
    type('Тут 2');
    await session.flush();
    expect(await titles()).toEqual(['Там']);
    const id = await session.saveAsNew();
    expect((await repo.get(id!))?.title).toBe('Тут 2');
    expect(await titles()).toEqual(['Там', 'Тут 2']);
    expect(await session.canLeave()).toBe(true);
  });

  it('a double tap on «Зберегти як нове завдання» makes one; a failed try can be repeated', async () => {
    type('Тут');
    await inOtherTab('Там');
    await vi.waitFor(() => expect(session.status()).toBe('conflict'));
    vi.spyOn(repo, 'create').mockRejectedValueOnce(new DOMException('x', 'AbortError'));
    expect(await session.saveAsNew()).toBeUndefined();
    expect(session.note()).not.toBe('');
    const ids = await Promise.all([session.saveAsNew(), session.saveAsNew()]);
    expect(ids.filter(Boolean)).toHaveLength(1);
    expect(await titles()).toEqual(['Там', 'Тут']);
  });

  it('a delete in another tab leaves it on the screen, and its undo goes on', async () => {
    const undo = await repo.delete(sheet.id);
    await vi.waitFor(() => expect(session.status()).toBe('deleted'));
    expect(session.loaded()).toEqual(sheet);
    await undo!();
    await vi.waitFor(() => expect(session.status()).toBe('saved'));
    type('Далі');
    await session.flush();
    expect(await titles()).toEqual(['Далі']);
  });

  it('a failed save says so, keeps the change and can be repeated', async () => {
    const save = vi.spyOn(repo, 'save').mockRejectedValueOnce(new DOMException('x', 'AbortError'));
    type('Друга');
    await session.flush();
    expect(session.status()).toBe('failed');
    expect(session.problem()?.message).toBe('Не вдалося зберегти зміни.');
    expect(session.hasUnsaved()).toBe(true);
    await session.flush();
    expect(save).toHaveBeenCalledTimes(2);
    expect(await titles()).toEqual(['Друга']);
  });

  it('forgets the worksheet when all data is erased in another tab', async () => {
    announceDataCleared();
    await vi.waitFor(() => expect(session.loaded()).toBeUndefined());
    expect(session.error()).toContain('не знайдено');
  });

  it('says that there is no such worksheet', async () => {
    session.open('none');
    await vi.waitFor(() => expect(session.error()).toContain('не знайдено'));
  });
});
