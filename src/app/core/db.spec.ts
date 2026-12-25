import Dexie from 'dexie';
import { AppDb } from './db';

describe('AppDb schema', () => {
  it('upgrades a v7 database and keeps existing data', async () => {
    const name = 'upgrade-v7-' + crypto.randomUUID();
    const previous = new Dexie(name);
    previous.version(7).stores({
      symbols: 'id, source, labelUk, *keywords, favourite, lastUsedAt',
      boards: 'id, type, updatedAt, childProfileId',
      stories: 'id, updatedAt, childProfileId',
      childProfiles: 'id',
      settings: 'id',
      talkBoards: 'id, updatedAt',
      scales: 'id, updatedAt',
      recordings: 'id, createdAt',
      passports: 'id, updatedAt',
      keyringSets: 'id, updatedAt',
    });
    const records = previous.tables.map((table) => ({
      table: table.name,
      row: { id: 'old-' + table.name, updatedAt: 1 },
    }));
    await Promise.all(records.map(({ table, row }) => previous.table(table).add(row)));
    previous.close();

    const db = new AppDb(name);
    try {
      await db.open();
      expect(db.verno).toBe(9);
      for (const { table, row } of records) expect(await db.table(table).get(row.id)).toEqual(row);
      expect(await db.voiceClips.count()).toBe(0);
      expect(await db.worksheets.count()).toBe(0);
      const blob = await new Response('ID3voice').blob();
      await db.voiceClips.put({ file: 'abc.mp3', blob });
      expect(await (await db.voiceClips.get('abc.mp3'))?.blob.text()).toBe('ID3voice');
    } finally {
      await db.delete();
    }
  });
});
