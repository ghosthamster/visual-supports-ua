import type { Story } from '../../core/models';
import { inCategory, searchReadyStories, searchSavedStories } from './story-search';
import { STORY_CATEGORIES, STORY_TEMPLATES } from './story-templates';

const ids = (query: string) => searchReadyStories(query).map((template) => template.id);

describe('story search', () => {
  it('keeps every story, in order, for an empty query', () => {
    expect(searchReadyStories('  ')).toEqual(STORY_TEMPLATES);
  });

  it('finds word forms in any letter case, stories about the word first', () => {
    for (const query of ['лікар', 'ЛІКАР', ' лікаря ', 'лікарі']) {
      expect(ids(query)[0], query).toBe('doctor');
      expect(ids(query), query).toContain('vaccination');
    }
    expect(ids('автобус')[0]).toBe('bus');
    expect(ids('ліфт')).toEqual(['elevator']);
  });

  it('finds words a teacher would type that the title does not have', () => {
    expect(ids('стрижка')).toEqual(['haircut']);
    expect(ids('поїзд')).toContain('riding-train');
    expect(ids('злість')).toEqual(['feeling-angry']);
    expect(ids('сирена')).toContain('air-raid');
  });

  it('treats every apostrophe, and a missing one, alike', () => {
    const expected = ids('здоров’я');
    expect(expected).toContain('vaccination');
    for (const query of ["здоров'я", 'здоровʼя', 'здоров`я', 'здоровя']) {
      expect(ids(query), query).toEqual(expected);
    }
  });

  it('needs every typed word', () => {
    expect(ids('йду до лікаря')[0]).toBe('doctor');
    expect(ids('лікар космос')).toEqual([]);
  });

  it('does not match a word by a short word or a chance beginning in the text', () => {
    // «про» and «під» are in most texts; «собою» is not a form of «собака».
    expect(ids('прогулянка').length).toBeLessThan(10);
    expect(ids('собака')).toEqual([]);
    expect(ids('?!')).toEqual([]);
  });

  it('searches the title and the text of saved stories', () => {
    const story = (id: string, title: string, text: string) =>
      ({ id, title, pages: [{ symbolIds: [], text }] }) as unknown as Story;
    const stories = [
      story('text', 'Наш вівторок', 'Ми підемо до лікаря.'),
      story('title', 'Лікар Оля', ''),
      story('other', 'Космос', ''),
    ];
    expect(searchSavedStories(stories, 'лікар').map((s) => s.id)).toEqual(['title', 'text']);
    // Any part of the title still matches, as the old title filter did.
    expect(searchSavedStories(stories, 'осмо').map((s) => s.id)).toEqual(['other']);
  });
});

describe('story categories', () => {
  it('lists every ready story under at least one known category, without repeats', () => {
    const known = new Set<string>(STORY_CATEGORIES.map((category) => category.id));
    for (const { id, categories } of STORY_TEMPLATES) {
      expect(categories.length, id).toBeGreaterThan(0);
      expect(new Set(categories).size, id).toBe(categories.length);
      expect(
        categories.every((category) => known.has(category)),
        id,
      ).toBe(true);
    }
  });

  it('has no empty category', () => {
    for (const { id } of STORY_CATEGORIES) {
      expect(STORY_TEMPLATES.filter((t) => inCategory(t, id)).length, id).toBeGreaterThan(2);
    }
  });
});
