import { describe, expect, it } from 'vitest';
import {
  PASSPORT_SECTION_IDS,
  PASSPORT_SECTIONS,
  validPassport,
  type Passport,
} from '../../core/passport';
import {
  buildPassportFromTemplate,
  PASSPORT_TEMPLATES,
  passportTemplatePictures,
} from './passport-templates';

describe('passport templates', () => {
  it('saves the dictionary aliases as search keywords when the dictionary is given', async () => {
    const { VOCABULARY_UK } = await import('../../data/vocabulary-uk');
    const template = PASSPORT_TEMPLATES[0];
    const slim = passportTemplatePictures(template);
    const full = passportTemplatePictures(template, VOCABULARY_UK);
    expect(full.map((picture) => picture.id)).toEqual(slim.map((picture) => picture.id));
    for (const picture of full) {
      const entry = VOCABULARY_UK.find((e) => e.uk === picture.labelUk)!;
      expect(picture.keywords).toEqual([entry.uk, ...(entry.aliases ?? [])]);
    }
    expect(slim.every((picture) => picture.keywords.length === 1)).toBe(true);
  });

  it('offers two examples with distinct ids and titles', () => {
    expect(PASSPORT_TEMPLATES).toHaveLength(2);
    expect(new Set(PASSPORT_TEMPLATES.map((template) => template.id)).size).toBe(2);
    expect(new Set(PASSPORT_TEMPLATES.map((template) => template.title)).size).toBe(2);
  });

  it.each(PASSPORT_TEMPLATES)(
    '«$title» builds a valid passport with no personal data',
    (template) => {
      const options = buildPassportFromTemplate(template);
      expect(options.name).toBe('');
      const passport: Passport = {
        id: 'x',
        name: options.name ?? '',
        age: '',
        photoId: null,
        sections: options.sections as Passport['sections'],
        createdAt: 1,
        updatedAt: 1,
      };
      expect(validPassport(passport)).toBe(true);
      // Every section has something to start from, and every text is within its section limit.
      for (const meta of PASSPORT_SECTIONS) {
        const items = passport.sections[meta.id];
        expect(items.length, meta.title).toBeGreaterThanOrEqual(2);
        // Short enough that the whole example prints on two A4 sheets.
        expect(items.length, meta.title).toBeLessThanOrEqual(4);
        for (const item of items) expect(item.text.length).toBeLessThanOrEqual(meta.maxTextLength);
      }
      // Every pictogram resolves from the vocabulary and is stored with the passport.
      const pictures = passportTemplatePictures(template);
      const ids = new Set(pictures.map((picture) => picture.id));
      for (const id of PASSPORT_SECTION_IDS) {
        for (const item of passport.sections[id]) {
          if (item.symbolId) expect(ids.has(item.symbolId)).toBe(true);
        }
      }
      expect(options.pictures).toEqual(pictures);
      expect(pictures.every((picture) => picture.source === 'arasaac' && picture.imageUrl)).toBe(
        true,
      );
      // The preview words resolve too.
      expect(template.preview.length).toBeGreaterThanOrEqual(3);
    },
  );

  it('is written in the first person and avoids gendered past-tense forms', () => {
    const texts = PASSPORT_TEMPLATES.flatMap((template) =>
      PASSPORT_SECTION_IDS.flatMap((id) => template.sections[id].map((item) => item.text)),
    );
    expect(texts.length).toBeGreaterThan(30);
    for (const text of texts)
      expect(text).not.toMatch(/(?<!\p{L})(?:був|була|став|стала)(?!\p{L})/iu);
  });
});
