import { TestBed } from '@angular/core/testing';
import type { AppDb } from '../../core/db';
import { ArasaacClient, ArasaacTimeoutError } from '../../core/services/arasaac-client';
import { BoardRepository } from '../../core/services/board-repository';
import { SymbolLibraryService } from '../../core/services/symbol-library.service';
import { setupTestDb } from '../../core/services/test-db';
import { BoardTemplateService, pinnedId } from './board-template.service';
import { BOARD_TEMPLATES } from './board-templates.gallery';

// Dexie captures the Blob constructor at module load (see symbol-library.service.spec).
await vi.hoisted(async () => {
  vi.stubGlobal('Blob', (await new Response().blob()).constructor);
});

describe('BoardTemplateService', () => {
  let db: AppDb;
  let service: BoardTemplateService;
  let fetchImageBlob: ReturnType<typeof vi.fn>;
  const template = (id: string) => BOARD_TEMPLATES.find((t) => t.id === id)!;

  beforeEach(() => {
    db = setupTestDb();
    fetchImageBlob = vi.fn(async () => new Blob(['png'], { type: 'image/png' }));
    TestBed.configureTestingModule({
      providers: [
        {
          provide: ArasaacClient,
          useValue: {
            imageUrl: (id: number) => `https://static.arasaac.org/pictograms/${id}/${id}_500.png`,
            fetchImageBlob,
          },
        },
      ],
    });
    service = TestBed.inject(BoardTemplateService);
  });
  afterEach(async () => {
    await db.delete();
  });

  it('creates a prefilled schedule whose pictures are cached for offline use', async () => {
    const board = await service.create(template('morning'));
    expect(board.type).toBe('schedule');
    expect(board.title).toBe('Ранкова рутина');
    expect(board.items.map((i) => i.label)).toEqual([
      'прокинутися',
      'туалет',
      'мити руки',
      'одягнутися',
      'сніданок',
      'чистити зуби',
      'йти до школи',
    ]);
    expect(board.items.every((i) => i.symbolId && !i.done)).toBe(true);
    expect(board.style.orientation).toBe('vertical');
    const stored = await TestBed.inject(BoardRepository).get(board.id);
    expect(stored).toEqual(board);
    for (const item of board.items) {
      const record = await db.symbols.get(item.symbolId!);
      expect(record?.source).toBe('arasaac');
      expect(record?.imageBlob).toBeInstanceOf(Blob);
    }
    expect(board.items[2].symbolId).toBe(`arasaac:${pinnedId('мити руки')}`);
  });

  it('fills «Спочатку» and «Потім», keeping their headings and colours', async () => {
    const board = await service.create(template('lesson-break'));
    expect(board.type).toBe('firstThen');
    expect(board.items).toEqual([
      expect.objectContaining({ heading: 'Спочатку', color: '#dc2626', label: 'урок' }),
      expect.objectContaining({ heading: 'Потім', color: '#16a34a', label: 'перерва' }),
    ]);
    expect(board.items.every((i) => i.symbolId)).toBe(true);
  });

  it('puts the reward on a five-token board and a custom label on a renamed step', async () => {
    const tokens = await service.create(template('tokens'));
    expect(tokens.items).toHaveLength(5);
    expect(tokens.reward).toMatchObject({ label: 'гратися', symbolId: 'arasaac:23392' });

    const shelter = await service.create(template('shelter'));
    expect(shelter.items.map((i) => i.label)).toContain('взяти навушники');
    const choice = await service.create(template('snack'));
    expect(choice.header).toBe('Я хочу...');
    expect(choice.items.map((i) => i.label)).toEqual(['яблуко', 'банан', 'печиво', 'вода']);
  });

  it('sizes token boards and sets the choice header from the template', async () => {
    const three = await service.create(template('tokens-3-tablet'));
    expect(three.items).toHaveLength(3);
    expect(three.style.tokenCount).toBe(3);
    expect(three.reward).toMatchObject({ label: 'планшет' });
    const ten = await service.create(template('tokens-10-gift'));
    expect(ten.items).toHaveLength(10);
    expect(ten.style.tokenCount).toBe(10);

    const feelings = await service.create(template('choice-feelings'));
    expect(feelings.header).toBe('Я почуваюся...');
    expect(feelings.items.map((i) => i.label)).toEqual([
      'веселий',
      'сумний',
      'сердитий',
      'наляканий',
    ]);
  });

  it('names the steps of a step-by-step schedule on the board', async () => {
    const board = await service.create(template('wash-hands'));
    expect(board.items.map((i) => i.label)).toEqual([
      'відкрити кран',
      'намилити руки',
      'потерти руки',
      'змити мило',
      'закрити кран',
      'витерти руки',
      'чисті руки',
    ]);
    expect(board.items.every((i) => i.symbolId && !i.done)).toBe(true);
  });

  it('can create every ready template', async () => {
    for (const t of BOARD_TEMPLATES) {
      const board = await service.create(t);
      expect(board.type, t.id).toBe(t.type);
      expect(board.title, t.id).toBe(t.title);
      if (t.type === 'token') expect(board.reward?.symbolId, t.id).toBeTruthy();
      else expect(board.items, t.id).toHaveLength(t.steps.length);
    }
  }, 60_000);

  it('stops waiting for every other picture once one has timed out', async () => {
    let calls = 0;
    fetchImageBlob.mockImplementation(async (_url: string, signal: AbortSignal) => {
      signal.throwIfAborted();
      if (!calls++) throw new ArasaacTimeoutError();
      return new Promise((_, reject) =>
        signal.addEventListener('abort', () => reject(signal.reason)),
      );
    });
    const board = await service.create(template('morning'));
    expect(board.items).toHaveLength(7);
    for (const item of board.items) {
      const record = await db.symbols.get(item.symbolId!);
      expect(record?.imageBlob).toBeUndefined();
      expect(record?.imageUrl).toContain('static.arasaac.org');
    }
  });

  it('uses the selected child profile', async () => {
    const profile = {
      id: 'p',
      displayName: 'Лев',
      favouriteRewardSymbolIds: [],
      preferredSymbolSize: 'XL' as const,
      boardColor: '#fff7cc',
    };
    await db.childProfiles.add(profile);
    const board = await service.create(template('after-school'), { childProfileId: 'p' });
    expect(board.childProfileId).toBe('p');
    expect(board.style).toMatchObject({ boardColor: '#fff7cc', symbolSize: 'XL' });
  });

  it('still creates the board offline, keeping the remote picture address', async () => {
    fetchImageBlob.mockRejectedValue(new Error('offline'));
    const board = await service.create(template('after-school'));
    expect(board.items).toHaveLength(4);
    const record = await db.symbols.get(board.items[0].symbolId!);
    expect(record?.imageBlob).toBeUndefined();
    expect(record?.imageUrl).toContain('static.arasaac.org');
  });
  it("restores a picture another tab deleted from the template's own record, not the old edits", async () => {
    const lesson = template('lesson-break');
    const id = `arasaac:${pinnedId(lesson.steps[0].word)}`;
    // The teacher renamed and starred this picture earlier.
    await service.create(lesson);
    await db.symbols.update(id, { labelUk: 'мій урок', favourite: true, keywords: ['мій урок'] });
    const boards = TestBed.inject(BoardRepository);
    const create = boards.create.bind(boards);
    vi.spyOn(boards, 'create').mockImplementation(async (...args) => {
      await db.symbols.clear(); // another tab deletes the library while the board is made
      return create(...args);
    });
    const board = await service.create(lesson);
    for (const item of board.items) expect(await db.symbols.get(item.symbolId!)).toBeDefined();
    const restored = await db.symbols.get(id);
    expect(restored?.labelUk).toBe(board.items[0].label);
    expect(restored?.labelUk).not.toBe('мій урок');
    expect(restored?.favourite).toBeUndefined();
    expect(restored?.keywords).not.toContain('мій урок');
    expect(restored?.imageBlob).toBeInstanceOf(Blob);
  });

  it('uses the template label when a locally edited picture is deleted during its download', async () => {
    const lesson = template('lesson-break');
    const sourceId = String(pinnedId(lesson.steps[0].word));
    const id = `arasaac:${sourceId}`;
    await db.symbols.add({
      id,
      source: 'arasaac',
      sourceId,
      labelUk: 'мій урок',
      keywords: ['мій урок'],
      favourite: true,
      attribution: '',
      lastUsedAt: 0,
    });
    const library = TestBed.inject(SymbolLibraryService);
    fetchImageBlob.mockImplementation(async (url: string) => {
      if (url.includes(`/${sourceId}/`)) await library.deleteSafely(id);
      return new Blob(['png'], { type: 'image/png' });
    });

    const board = await service.create(lesson);
    const restored = await db.symbols.get(id);
    expect(restored?.labelUk).toBe(board.items[0].label);
    expect(restored?.keywords).toEqual([board.items[0].label]);
    expect(restored?.favourite).toBeUndefined();
  });
});
