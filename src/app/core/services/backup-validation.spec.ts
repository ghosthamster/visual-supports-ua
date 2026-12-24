import { TestBed } from '@angular/core/testing';
import { BACKUP_SCHEMA_VERSION, type BackupFile, type SymbolRecord } from '../models';
import { BackupService } from './backup.service';
import { BoardRepository } from './board-repository';
import { setupTestDb } from './test-db';
import type { AppDb } from '../db';

/** Base64 of the first bytes of real files (what the app itself writes). */
const JPEG = '/9j/4AAQSkZJRgAB'; // FF D8 FF E0 00 10 4A 46 49 46 00 01
const PNG = 'iVBORw0KGgoAAAAN'; // 89 50 4E 47 0D 0A 1A 0A 00 00 00 0D
const WEBP = 'UklGRgAAAABXRUJQ'; // RIFF 00 00 00 00 WEBP
const GIF = 'R0lGODlhAQABAAAA'; // GIF89a…
const SVG = btoa('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>');
const HTML = btoa('<!doctype html><script>alert(1)</script>');

describe('backup import validation', () => {
  let db: AppDb;
  let backups: BackupService;
  let boards: BoardRepository;
  const photo: SymbolRecord = {
    id: 'photo:example',
    source: 'photo',
    sourceId: '',
    labelUk: 'фото',
    keywords: ['фото'],
    attribution: '',
  };
  const empty: BackupFile = {
    app: 'visual-supports-ua',
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: '2026-12-11T00:00:00.000Z',
    symbols: [],
    boards: [],
    stories: [],
    talkBoards: [],
    scales: [],
    childProfiles: [],
  };
  const file = (data: unknown) => new Blob([JSON.stringify(data)]);

  beforeEach(async () => {
    // fake-indexeddb uses Node's structuredClone, which only preserves native Blobs.
    vi.stubGlobal('Blob', (await new Response().blob()).constructor);
    db = setupTestDb();
    backups = TestBed.inject(BackupService);
    boards = TestBed.inject(BoardRepository);
  });
  afterEach(async () => {
    vi.unstubAllGlobals();
    db.close();
  });

  describe('symbol images', () => {
    it.each([
      ['jpeg', JPEG],
      ['png', PNG],
      ['webp', WEBP],
    ])('accepts a real %s picture and keeps its type', async (type, body) => {
      const incoming = { ...photo, imageBase64: `data:image/${type};base64,${body}` };
      await backups.importBackup(file({ ...empty, symbols: [incoming] }), 'replace');
      expect((await db.symbols.get(photo.id))?.imageBlob?.type).toBe(`image/${type}`);
    });

    it('accepts a real picture whose data URL carries MIME parameters and normalises its type', async () => {
      const incoming = { ...photo, imageBase64: `data:image/png;charset=utf-8;base64,${PNG}` };
      await backups.importBackup(file({ ...empty, symbols: [incoming] }), 'replace');
      expect((await db.symbols.get(photo.id))?.imageBlob?.type).toBe('image/png');
    });

    it.each([
      ['svg', `data:image/svg+xml;base64,${SVG}`],
      ['svg with parameters', `data:image/svg+xml;charset=utf-8;base64,${SVG}`],
      ['html', `data:text/html;base64,${HTML}`],
      ['html under an image type', `data:image/png;base64,${HTML}`],
      ['svg under an image type', `data:image/jpeg;base64,${SVG}`],
      ['a gif', `data:image/gif;base64,${GIF}`],
      ['no type', `data:;base64,${JPEG}`],
      ['a generic type', `data:application/octet-stream;base64,${JPEG}`],
      ['a png labelled as jpeg', `data:image/jpeg;base64,${PNG}`],
      ['a jpeg labelled as webp', `data:image/webp;base64,${JPEG}`],
      ['an empty payload', 'data:image/png;base64,'],
      ['spaces in the payload', `data:image/png;base64,${PNG.slice(0, 8)} ${PNG.slice(8)}`],
      ['a payload that is not whole quadruples', `data:image/png;base64,${PNG}AA`],
      ['padding in the middle', `data:image/png;base64,iVBO=Rw0KGgoAAAAN`],
      ['a non-base64 encoding', `data:image/png;charset=utf-8,${PNG}`],
      ['not a data URL', 'javascript:alert(1)'],
    ])('drops %s but keeps the symbol and the rest of the backup', async (_name, imageBase64) => {
      const incoming = { ...photo, imageBase64 };
      await backups.importBackup(file({ ...empty, symbols: [incoming] }), 'replace');
      const stored = await db.symbols.get(photo.id);
      expect(stored?.labelUk).toBe(photo.labelUk);
      expect(stored?.imageBlob).toBeUndefined();
    });

    it('keeps the local picture when a merge brings an unsafe one', async () => {
      const local = { ...photo, imageBase64: `data:image/jpeg;base64,${JPEG}` };
      await backups.importBackup(file({ ...empty, symbols: [local] }), 'replace');
      const incoming = { ...photo, imageBase64: `data:image/svg+xml;base64,${SVG}` };
      await backups.importBackup(file({ ...empty, symbols: [incoming] }), 'merge');
      expect((await db.symbols.get(photo.id))?.imageBlob?.type).toBe('image/jpeg');
    });

    it.each([
      ['a number', 5],
      ['an object', { url: 'x' }],
    ])('rejects %s as a damaged file', async (_name, imageBase64) => {
      const incoming = { ...photo, imageBase64 };
      await expect(
        backups.importBackup(file({ ...empty, symbols: [incoming] }), 'merge'),
      ).rejects.toThrow('пошкоджено');
      await expect(backups.inspectBackup(file({ ...empty, symbols: [incoming] }))).rejects.toThrow(
        'пошкоджено',
      );
      expect(await db.symbols.count()).toBe(0);
    });

    it('does not touch the local data when a damaged symbol is rejected on a full replace', async () => {
      const board = await boards.create('schedule');
      const incoming = { ...photo, imageBase64: 5 };
      await expect(
        backups.importBackup(file({ ...empty, symbols: [incoming] }), 'replace'),
      ).rejects.toThrow('пошкоджено');
      expect(await boards.list()).toEqual([board]);
    });
  });

  describe('symbol image URLs', () => {
    it.each([
      'https://static.arasaac.org/pictograms/2248/2248_300.png',
      'https://api.arasaac.org/v1/pictograms/2248',
    ])('accepts %s', async (imageUrl) => {
      const symbol = { ...photo, id: 'arasaac:2248', source: 'arasaac' as const, imageUrl };
      await backups.importBackup(file({ ...empty, symbols: [symbol] }), 'replace');
      expect((await db.symbols.get('arasaac:2248'))?.imageUrl).toBe(imageUrl);
    });

    it.each([
      'https://static.arasaac.org@evil.test/x.png',
      'https://static.arasaac.org:8443/x.png',
      'https://user:secret@static.arasaac.org/x.png',
      'https://static.arasaac.org.evil.test/x.png',
      'https://evil.test/static.arasaac.org/x.png',
      'https://sub.static.arasaac.org/x.png',
      'http://static.arasaac.org/x.png',
      'HTTP://static.arasaac.org/x.png',
      'ftp://static.arasaac.org/x.png',
      'data:image/png;base64,' + PNG,
      'static.arasaac.org/x.png',
      '//static.arasaac.org/x.png',
      '',
      7,
    ])('rejects %s', async (imageUrl) => {
      const symbol = { ...photo, id: 'arasaac:2248', source: 'arasaac' as const, imageUrl };
      await expect(
        backups.importBackup(file({ ...empty, symbols: [symbol] }), 'merge'),
      ).rejects.toThrow('пошкоджено');
    });
  });

  describe('colours', () => {
    async function board() {
      const created = await boards.create('schedule');
      await boards.delete(created.id);
      return created;
    }

    it.each(['#fff', '#1f5c99', '#1F5C99', '#1f5c99cc', ''])(
      'accepts the board colour %j',
      async (c) => {
        const saved = await board();
        const data = { ...empty, boards: [{ ...saved, style: { ...saved.style, boardColor: c } }] };
        await backups.importBackup(file(data), 'replace');
        expect((await boards.get(saved.id))?.style.boardColor).toBe(c);
      },
    );

    it.each([
      'red',
      'rgb(0,0,0)',
      'url(https://evil.test/x)',
      '#12',
      '#12345',
      '#ggg',
      'javascript:alert(1)',
      '#fff; background: url(x)',
      '#fff"><img src=x onerror=alert(1)>',
      null,
      5,
    ])('rejects the board colour %j', async (boardColor) => {
      const saved = await board();
      const data = { ...empty, boards: [{ ...saved, style: { ...saved.style, boardColor } }] };
      await expect(backups.importBackup(file(data), 'replace')).rejects.toThrow('пошкоджено');
    });

    it.each(['red', 'url(x)', '#12', '#fff; color: red', 7, null])(
      'rejects the step colour %j',
      async (color) => {
        const saved = await board();
        const items = saved.items.map((item, i) => (i === 0 ? { ...item, color } : item));
        await expect(
          backups.importBackup(file({ ...empty, boards: [{ ...saved, items }] }), 'replace'),
        ).rejects.toThrow('пошкоджено');
      },
    );

    it('accepts a hex step colour and a reward colour', async () => {
      const saved = await board();
      const items = saved.items.map((item, i) => (i === 0 ? { ...item, color: '#dc2626' } : item));
      const reward = { symbolId: null, done: false, color: '#16a34a' };
      await backups.importBackup(
        file({ ...empty, boards: [{ ...saved, items, reward }] }),
        'replace',
      );
      const restored = await boards.get(saved.id);
      expect(restored?.items[0].color).toBe('#dc2626');
      expect(restored?.reward?.color).toBe('#16a34a');
    });

    it('rejects a bad reward colour', async () => {
      const saved = await board();
      const reward = { symbolId: null, done: false, color: 'red' };
      await expect(
        backups.importBackup(file({ ...empty, boards: [{ ...saved, reward }] }), 'replace'),
      ).rejects.toThrow('пошкоджено');
    });

    it.each([
      ['#ffffff', true],
      ['', true],
      ['red', false],
      ['url(x)', false],
    ])('profile colour %j is accepted: %s', async (boardColor, ok) => {
      const profile = {
        id: 'p1',
        displayName: 'Лев',
        favouriteRewardSymbolIds: [],
        preferredSymbolSize: 'M',
        boardColor,
      };
      const result = backups.importBackup(file({ ...empty, childProfiles: [profile] }), 'replace');
      if (ok) await expect(result).resolves.toEqual({ kidHome: 'none' });
      else await expect(result).rejects.toThrow('пошкоджено');
    });
  });
});
