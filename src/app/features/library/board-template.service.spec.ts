import { TestBed } from '@angular/core/testing';
import type { AppDb } from '../../core/db';
import { ArasaacClient } from '../../core/services/arasaac-client';
import { BoardRepository } from '../../core/services/board-repository';
import { setupTestDb } from '../../core/services/test-db';
import { BoardTemplateService } from './board-template.service';
import { BOARD_TEMPLATES, pinnedId } from './board-templates';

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
});
