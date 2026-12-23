import type { Scale } from '../../core/scale';
import { labelLines } from '../boards/label-fit';

/** Text sizes (pt) and picture sizes (mm) of a scale poster. */
export interface PosterFit {
  readonly titlePt: number;
  readonly labelPt: number;
  readonly bodyPt: number;
  readonly pictureMm: number;
}

export const STRATEGY_PREFIX = 'Що можна зробити:';

/** Printable box of the poster on A4, with room for a two-line attribution under it. */
const WIDTH_MM = 186;
const HEIGHT_MM = 255;
const TITLE_PT = 26;
const TITLE_GAP_MM = 4;
const LEVEL_GAP_MM = 3;
const NUMBER_MM = 15;
const MM_PER_PT = 25.4 / 72;
/** Never below the first of each pair; the second is used when every level has the room. */
const LABEL_PT = [14, 26] as const;
const BODY_PT = [10.5, 17] as const;
const STEPS = 20;

/** Lines in the wider of the two app fonts. */
const lines = (text: string, widthMm: number, pt: number): number =>
  text
    ? Math.max(labelLines(text, 'Nunito', widthMm, pt), labelLines(text, 'Andika', widthMm, pt))
    : 0;

/**
 * The largest text at which every level still fits its box with whole words. All levels share the
 * sizes, so no level looks more important than another.
 */
export function fitPoster(scale: Scale): PosterFit {
  const count = Math.max(1, scale.levels.length);
  const titleMm = lines(scale.title, WIDTH_MM, TITLE_PT) * TITLE_PT * 1.15 * MM_PER_PT;
  const levelsMm = HEIGHT_MM - (Number.isFinite(titleMm) ? titleMm : 40) - TITLE_GAP_MM;
  const row = scale.orientation === 'horizontal';
  const boxMm = row ? levelsMm : (levelsMm - (count - 1) * LEVEL_GAP_MM) / count;
  let pictureMm: number;
  let widthMm: number;
  let heightMm: number;
  if (row) {
    // Borders 1.4 mm and padding 4 mm across; a number, a picture and the text one under another.
    widthMm = (WIDTH_MM - (count - 1) * LEVEL_GAP_MM) / count - 5.4;
    pictureMm = Math.min(widthMm, 44);
    heightMm = boxMm - 10 - NUMBER_MM - pictureMm - 7;
  } else {
    pictureMm = Math.min(44, Math.floor((boxMm - 6.4) * 0.9));
    widthMm = WIDTH_MM - 10.9 - NUMBER_MM - pictureMm - 7;
    heightMm = boxMm - 6.4;
  }
  const texts = scale.levels.map(({ label, description, strategy }) => ({
    label,
    body: [description, strategy && `${STRATEGY_PREFIX} ${strategy}`].filter(Boolean) as string[],
  }));
  const fits = (labelPt: number, bodyPt: number) =>
    texts.every(({ label, body }) => {
      const labelTotal = lines(label, widthMm, labelPt) * labelPt * 1.15;
      const bodyLines = body.reduce((sum, text) => sum + lines(text, widthMm, bodyPt), 0);
      return (labelTotal + bodyLines * bodyPt * 1.25) * MM_PER_PT + body.length <= heightMm;
    });
  /** The largest size, up to `max`, that breaks no word. */
  const whole = (all: string[], [min, max]: readonly [number, number]): number => {
    for (let pt = max; pt > min; pt -= 0.5) {
      if (all.every((text) => Number.isFinite(lines(text, widthMm, pt)))) return pt;
    }
    return min;
  };
  const labelMax = whole(
    texts.map((text) => text.label),
    LABEL_PT,
  );
  const bodyMax = whole(
    texts.flatMap((text) => text.body),
    BODY_PT,
  );
  const between = (min: number, max: number, part: number) =>
    Math.floor((min + (max - min) * part) * 2) / 2;
  for (let step = STEPS; step > 0; step--) {
    const labelPt = between(LABEL_PT[0], labelMax, step / STEPS);
    const bodyPt = between(BODY_PT[0], bodyMax, step / STEPS);
    if (fits(labelPt, bodyPt)) return { titlePt: TITLE_PT, labelPt, bodyPt, pictureMm };
  }
  // Too much text to grow: the sizes and the picture as before.
  return {
    titlePt: 20,
    labelPt: LABEL_PT[0],
    bodyPt: BODY_PT[0],
    pictureMm: Math.min(pictureMm, row ? 20 : 24),
  };
}
