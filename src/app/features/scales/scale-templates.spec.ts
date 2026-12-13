import { describe, expect, it } from 'vitest';
import {
  defaultScaleColors,
  defaultScaleLevels,
  SCALE_COLOR_PALETTE,
  type Scale,
  validScale,
} from '../../core/scale';
import { VOCABULARY_UK } from '../../data/vocabulary-uk';
import { contrastRatio, pickReadableTextColor } from '../boards/color-contrast';
import { buildScaleFromTemplate, SCALE_TEMPLATES } from './scale-templates';

describe('Scale templates and validation', () => {
  it('provides 13 starter templates with unique ids and titles covering 3- and 5-level scales', () => {
    expect(SCALE_TEMPLATES).toHaveLength(13);

    const ids = SCALE_TEMPLATES.map((t) => t.id);
    const titles = SCALE_TEMPLATES.map((t) => t.title);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(titles).size).toBe(titles.length);
    expect(titles).toEqual([
      'Мій голос',
      'Термометр емоцій',
      'Наскільки гучно',
      'Мій біль',
      'Скільки енергії',
      'Як я себе почуваю',
      'Моя тривога',
      'Моя втома',
      'Наскільки велика проблема',
      'Мій голод',
      'Особистий простір',
      'Наскільки складне завдання',
      'Чи потрібна перерва',
    ]);
    expect(SCALE_TEMPLATES.find((t) => t.title === 'Як я себе почуваю')?.levelCount).toBe(3);
    expect(SCALE_TEMPLATES.find((t) => t.title === 'Особистий простір')?.levelCount).toBe(3);
    expect(SCALE_TEMPLATES.find((t) => t.title === 'Чи потрібна перерва')?.levelCount).toBe(3);
  });

  it.each(SCALE_TEMPLATES)(
    'template «$title» references valid pinned VOCABULARY_UK keys and builds a valid scale',
    (template) => {
      expect(template.levels).toHaveLength(template.levelCount);
      expect(template.previewIndex).toBeGreaterThanOrEqual(0);
      expect(template.previewIndex).toBeLessThan(template.levels.length);

      for (const [index, level] of template.levels.entries()) {
        expect(level.number).toBe(index + 1);
        expect(level.label.trim().length).toBeGreaterThan(0);
        expect(level.description.trim().length).toBeGreaterThan(0);
        expect(level.strategy.trim().length).toBeGreaterThan(0);

        const vocabEntry = VOCABULARY_UK.find((entry) => entry.uk === level.vocabularyKey);
        expect(vocabEntry, `Missing vocabulary key: ${level.vocabularyKey}`).toBeDefined();
        expect(
          vocabEntry?.arasaacId,
          `Missing arasaacId for vocabulary key: ${level.vocabularyKey}`,
        ).toBeTypeOf('number');
      }

      const built = buildScaleFromTemplate(template, VOCABULARY_UK);
      expect(built.pictures).toHaveLength(template.levelCount);
      for (const [index, picture] of built.pictures.entries()) {
        const entry = VOCABULARY_UK.find((e) => e.uk === template.levels[index].vocabularyKey)!;
        expect(picture.keywords).toEqual([entry.uk, ...(entry.aliases ?? [])]);
        expect(picture.sourceId).toBe(String(entry.arasaacId));
      }
      // Without the dictionary the pinned picture is the same; only the aliases are missing.
      const slim = buildScaleFromTemplate(template);
      expect(slim.pictures.map((p) => p.sourceId)).toEqual(built.pictures.map((p) => p.sourceId));
      const scale: Scale = {
        id: `test-${template.id}`,
        title: built.title,
        levelCount: built.levelCount,
        levels: built.levels,
        orientation: built.orientation,
        sound: true,
        createdAt: 1,
        updatedAt: 1,
      };
      expect(validScale(scale)).toBe(true);
    },
  );

  it.each(SCALE_TEMPLATES)(
    'template «$title» is graded: default colour ramp, distinct labels and strategies',
    (template) => {
      const ramp = defaultScaleColors(template.levelCount);
      for (const [index, level] of template.levels.entries()) {
        expect(level.color, `${template.id} level ${level.number}`).toBe(ramp[index]);
      }
      for (const field of ['label', 'description', 'strategy'] as const) {
        const values = template.levels.map((level) => level[field]);
        expect(new Set(values).size, `${template.id}: duplicate ${field}`).toBe(values.length);
      }
      expect(template.summary.endsWith('.')).toBe(true);
    },
  );

  it('passes WCAG AA contrast checks in color-contrast.ts for every template level and palette colour', () => {
    const allColors = new Set<string>([
      ...defaultScaleColors(5),
      ...defaultScaleColors(3),
      ...SCALE_COLOR_PALETTE.map((swatch) => swatch.hex),
      ...SCALE_TEMPLATES.flatMap((t) => t.levels.map((l) => l.color)),
    ]);

    for (const color of allColors) {
      const fg = pickReadableTextColor(color);
      expect(fg, `Unparseable colour ${color}`).not.toBeNull();
      const ratio = contrastRatio(color, fg);
      expect(ratio, `Contrast ratio for ${color} with ${fg}`).not.toBeNull();
      expect(ratio!, `Contrast ratio for ${color} with ${fg}`).toBeGreaterThanOrEqual(4.5);
    }

    // Default ramps also maintain >= 4.5:1 contrast against white paper and day surface.
    for (const color of [...defaultScaleColors(5), ...defaultScaleColors(3)]) {
      expect(contrastRatio(color, '#ffffff')!).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(color, '#f7f4ee')!).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('strictly validates scale records and rejects malformed shapes', () => {
    const base: Scale = {
      id: 'scale-1',
      title: 'Мій голос',
      levelCount: 3,
      levels: defaultScaleLevels(3),
      orientation: 'vertical',
      sound: true,
      createdAt: 100,
      updatedAt: 100,
    };
    expect(validScale(base)).toBe(true);
    expect(validScale({ ...base, title: '  ' })).toBe(false);
    expect(validScale({ ...base, levelCount: 4 as unknown as 3 })).toBe(false);
    expect(validScale({ ...base, orientation: 'diagonal' as unknown as 'vertical' })).toBe(false);
    expect(validScale({ ...base, sound: 'yes' as unknown as boolean })).toBe(false);
    expect(validScale({ ...base, levels: defaultScaleLevels(5) })).toBe(false);
    expect(
      validScale({
        ...base,
        levels: base.levels.map((l, i) => (i === 1 ? { ...l, number: 99 } : l)),
      }),
    ).toBe(false);
    expect(
      validScale({
        ...base,
        levels: base.levels.map((l, i) => (i === 0 ? { ...l, color: 'not-a-color' } : l)),
      }),
    ).toBe(false);
    expect(
      validScale({
        ...base,
        levels: base.levels.map((l, i) => (i === 0 ? { ...l, label: '' } : l)),
      }),
    ).toBe(false);
    expect(
      validScale({
        ...base,
        levels: base.levels.map((l, i) => (i === 0 ? { ...l, symbolId: '   ' } : l)),
      }),
    ).toBe(false);
  });
});
