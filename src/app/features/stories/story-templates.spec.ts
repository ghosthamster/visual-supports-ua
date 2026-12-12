import { TestBed } from '@angular/core/testing';
import type { AppDb } from '../../core/db';
import { StoryRepository } from '../../core/services/story-repository';
import { setupTestDb } from '../../core/services/test-db';
import { VOCABULARY_UK } from '../../data/vocabulary-uk';
import { StoryTemplateService } from './story-template.service';
import { STORY_TEMPLATES, storyTemplatePinnedId, storyTemplateWords } from './story-templates';

describe('STORY_TEMPLATES', () => {
  it('defines four starter Ukrainian social stories with unique ids and titles', () => {
    expect(STORY_TEMPLATES.map((t) => t.title)).toEqual([
      'Я йду до перукаря',
      'Коли звучить тривога',
      'Я чекаю своєї черги',
      'Я мию руки',
    ]);
    expect(new Set(STORY_TEMPLATES.map((t) => t.id)).size).toBe(STORY_TEMPLATES.length);
  });

  it('references only curated VOCABULARY_UK entries with pinned ARASAAC ids', () => {
    const known = new Map(VOCABULARY_UK.map((entry) => [entry.uk, entry]));
    for (const template of STORY_TEMPLATES) {
      expect(template.preview.length).toBeGreaterThanOrEqual(3);
      expect(template.preview.length).toBeLessThanOrEqual(4);
      expect(template.pages.length).toBeGreaterThanOrEqual(4);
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
    const weakIds = new Set([2272, 2248, 6625, 8223]);
    for (const template of STORY_TEMPLATES) {
      for (const word of storyTemplateWords(template)) {
        const id = storyTemplatePinnedId(word)!;
        expect(weakIds.has(id), `${template.id}: «${word}» uses weak pictogram ${id}`).toBe(false);
      }
      for (const page of template.pages) {
        expect(page.text).not.toMatch(/\bчекаємо відбій\b/i);
        expect(page.text).not.toMatch(/\b(впорався|здоровим|готовий)\b/i);
      }
    }
    const airRaid = STORY_TEMPLATES.find((t) => t.id === 'air-raid')!;
    expect(airRaid.pages.some((p) => p.text.includes('чекаємо на відбій'))).toBe(true);
    expect(storyTemplatePinnedId('укриття')).toBe(37549);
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
});
