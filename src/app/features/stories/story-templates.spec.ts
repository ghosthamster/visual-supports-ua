import { TestBed } from '@angular/core/testing';
import type { AppDb } from '../../core/db';
import { StoryRepository } from '../../core/services/story-repository';
import { setupTestDb } from '../../core/services/test-db';
import { VOCABULARY_UK } from '../../data/vocabulary-uk';
import { StoryTemplateService } from './story-template.service';
import { STORY_TEMPLATES, storyTemplatePinnedId, storyTemplateWords } from './story-templates';

describe('STORY_TEMPLATES', () => {
  it('defines 56 starter Ukrainian social stories with unique ids and titles', () => {
    expect(STORY_TEMPLATES.map((t) => t.title)).toEqual([
      'Я йду до перукаря',
      'Коли звучить тривога',
      'Я чекаю своєї черги',
      'Я мию руки',
      'Я йду до лікаря',
      'Я йду до стоматолога',
      'Новий учитель',
      'Ми їдемо автобусом',
      'Перерва в школі',
      'Коли гучно',
      'Я їм у їдальні',
      'Я лягаю спати',
      'Перший день у школі',
      'Евакуація з будинку',
      'Ми в укритті',
      'У гостях у бабусі й дідуся',
      'День народження друга',
      'Коли я програю у грі',
      'Коли плани змінюються',
      'Ми йдемо в магазин',
      'Ми їдемо потягом',
      'Мені роблять щеплення',
      'Я здаю аналіз крові',
      'Купання і миття голови',
      'Я чищу зуби',
      'Туалет у школі',
      'Я прошу про допомогу',
      'Я ввічливо кажу «ні»',
      'Я ділюся іграшками',
      'Новий одяг',
      'Новий рік',
      'Я йду в басейн',
      'День фотографій',
      'Коли хтось плаче',
      'Коли вимикають світло',
      'Ремінь безпеки в машині',
      'Я йду до логопеда',
      'Заняття з психологом',
      'Я чекаю в поліклініці',
      'Я гуляю на дитячому майданчику',
      'Я їду в ліфті',
      'Візит до бібліотеки',
      'Я підстригаю нігті',
      'Я одягаюся і взуваюся',
      'Шкільне свято',
      'Екскурсія',
      'Ми летимо літаком',
      'Ми йдемо в кафе',
      'Коли я хворію і залишаюся вдома',
      'Новий брат чи сестра',
      'Ми переїжджаємо',
      'Коли мені нудно',
      'Коли я злюся',
      'Особистий простір',
      'Коли батьки йдуть на роботу',
      'Канікули',
    ]);
    expect(new Set(STORY_TEMPLATES.map((t) => t.id)).size).toBe(STORY_TEMPLATES.length);
    expect(new Set(STORY_TEMPLATES.map((t) => t.title)).size).toBe(STORY_TEMPLATES.length);
  });

  it('references only curated VOCABULARY_UK entries with pinned ARASAAC ids', () => {
    const known = new Map(VOCABULARY_UK.map((entry) => [entry.uk, entry]));
    for (const template of STORY_TEMPLATES) {
      expect(template.preview.length).toBeGreaterThanOrEqual(3);
      expect(template.preview.length).toBeLessThanOrEqual(4);
      expect(template.pages.length).toBeGreaterThanOrEqual(4);
      const pageWords = template.pages.flatMap((page) => page.words);
      expect(pageWords).toEqual(expect.arrayContaining([...template.preview]));
      for (const page of template.pages) {
        expect(page.words.length).toBeGreaterThanOrEqual(1);
        expect(page.words.length).toBeLessThanOrEqual(2);
        expect(page.text.trim().length).toBeGreaterThan(5);
      }
      for (const word of storyTemplateWords(template)) {
        expect(known.has(word), `${template.id}: «${word}» is not in VOCABULARY_UK`).toBe(true);
        expect(known.get(word)!.arasaacId, `${template.id}: «${word}» is not pinned`).toBeTypeOf(
          'number',
        );
        expect(storyTemplatePinnedId(word)).toBe(known.get(word)!.arasaacId);
      }
    }
  });

  it('uses accurate pictograms and gender-neutral, grammatical Ukrainian wording', () => {
    const ungrammaticalAlert = /(?<!\p{L})чекаємо відбій(?!\p{L})/iu;
    const genderedWording = /(?<!\p{L})(впорався|здоровим|готовий)(?!\p{L})/iu;
    // Verify the Unicode-aware boundaries actually match Cyrillic words.
    expect('Ми чекаємо відбій.'.match(ungrammaticalAlert)).not.toBeNull();
    expect('Я впорався!'.match(genderedWording)).not.toBeNull();

    const weakIds = new Set([
      2272, 2248, 6625, 8223, 37549,
      // Hands at a fire («теплий»), a climb down gym bars.
      8521, 8035,
    ]);
    for (const template of STORY_TEMPLATES) {
      for (const word of storyTemplateWords(template)) {
        const id = storyTemplatePinnedId(word)!;
        expect(weakIds.has(id), `${template.id}: «${word}» uses weak pictogram ${id}`).toBe(false);
      }
      for (const page of template.pages) {
        expect(page.text).not.toMatch(ungrammaticalAlert);
        expect(page.text).not.toMatch(genderedWording);
      }
    }
    const airRaid = STORY_TEMPLATES.find((t) => t.id === 'air-raid')!;
    expect(airRaid.pages.some((p) => p.text.includes('чекаємо на відбій'))).toBe(true);
    expect(storyTemplatePinnedId('укриття')).toBe(27482);
  });

  it('follows Carol Gray style: no threats, no unkeepable promises, no russianisms', () => {
    const forbidden: readonly [string, RegExp][] = [
      ['threat «якщо ти не…»', /(?<!\p{L})якщо ти не(?!\p{L})/iu],
      ['pain promise', /(?<!\p{L})(не буде боляче|зовсім не боляче|без болю)(?!\p{L})/iu],
      [
        'safety guarantee',
        /(?<!\p{L})(нічого поганого не станеться|нічого не станеться)(?!\p{L})/iu,
      ],
      [
        'russianism',
        /(?<!\p{L})(приймати участь|на протязі|в даний момент|при зустрічі)(?!\p{L})/iu,
      ],
      ['masculine first-person past', /(?<!\p{L})я [\p{L}]+(вся|ив|ів|ав)(?!\p{L})/iu],
    ];
    for (const [name, pattern] of forbidden) {
      for (const template of STORY_TEMPLATES) {
        for (const page of template.pages) {
          expect(page.text, `${template.id}: ${name}`).not.toMatch(pattern);
        }
        expect(template.summary, `${template.id}: ${name} in summary`).not.toMatch(pattern);
      }
    }
  });

  it('keeps the shelter and blackout stories calm and free of open flames', () => {
    const shelter = STORY_TEMPLATES.find((t) => t.id === 'in-shelter')!;
    expect(shelter.pages.map((p) => p.text).join(' ')).toContain('відбій');
    const outage = STORY_TEMPLATES.find((t) => t.id === 'power-outage')!;
    expect(storyTemplateWords(outage)).not.toContain('свічка');
    expect(outage.pages.map((p) => p.text).join(' ')).not.toMatch(/свічк/iu);
  });
});

describe('StoryTemplateService', () => {
  let db: AppDb;
  let service: StoryTemplateService;
  let stories: StoryRepository;

  beforeEach(async () => {
    vi.stubGlobal('Blob', (await new Response().blob()).constructor);
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(new Uint8Array([1, 2, 3]), { status: 200 })),
    );
    db = setupTestDb();
    service = TestBed.inject(StoryTemplateService);
    stories = TestBed.inject(StoryRepository);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    await db.delete();
  });

  it('creates a story from a template and saves all its symbols offline-ready', async () => {
    const template = STORY_TEMPLATES[1]; // Коли звучить тривога
    const created = await service.create(template);

    expect(created.title).toBe(template.title);
    expect(created.pages).toHaveLength(template.pages.length);
    for (const [i, page] of created.pages.entries()) {
      expect(page.text).toBe(template.pages[i].text);
      expect(page.symbolIds).toHaveLength(template.pages[i].words.length);
      for (const id of page.symbolIds) {
        expect(await db.symbols.get(id)).toBeDefined();
      }
    }
    expect(await stories.get(created.id)).toEqual(created);
  });

  it('still creates the story when offline image fetches fail', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    const created = await service.create(STORY_TEMPLATES[3]);
    expect(created.title).toBe('Я мию руки');
    expect(created.pages).toHaveLength(5);
    expect((await db.symbols.count()) > 0).toBe(true);
  });

  it('re-adds symbols deleted in another tab mid-download inside the final create transaction', async () => {
    const template = STORY_TEMPLATES[3]; // Я мию руки
    const firstWordId = `arasaac:${storyTemplatePinnedId(template.pages[0].words[0])!}`;
    let fetchCount = 0;
    let releaseLast!: () => void;
    const totalWords = new Set(template.pages.flatMap((page) => [...page.words])).size;

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        fetchCount++;
        if (fetchCount === totalWords) {
          await new Promise<void>((resolve) => {
            releaseLast = resolve;
          });
        }
        return new Response(new Uint8Array([1, 2, 3]), { status: 200 });
      }),
    );

    const creation = service.create(template);
    // Wait until the first symbol is stored and the last download is paused.
    await vi.waitFor(async () => {
      expect(await db.symbols.get(firstWordId)).toBeDefined();
      expect(releaseLast).toBeDefined();
    });

    // Simulate another tab deleting the first symbol while later symbols are still downloading.
    await db.symbols.delete(firstWordId);
    expect(await db.symbols.get(firstWordId)).toBeUndefined();

    releaseLast();
    const created = await creation;

    // The final create transaction must restore the deleted symbol so no dangling reference exists.
    for (const page of created.pages) {
      for (const id of page.symbolIds) {
        expect(await db.symbols.get(id), `symbol ${id} must exist`).toBeDefined();
      }
    }
  });

  it('fails clearly if ensureSymbols validation detects an unrecoverable missing symbol', async () => {
    await expect(
      stories.create({ ensureSymbols: [] }, (story) => ({
        ...story,
        title: 'Із видаленим символом',
        pages: [{ symbolIds: ['arasaac:999999'], text: 'Сторінка' }],
      })),
    ).rejects.toThrow('видалено');
    expect(await stories.list()).toHaveLength(0);
  });
});
