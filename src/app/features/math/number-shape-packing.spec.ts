import {
  defaultNumberShapeSettings,
  numberShapeGeometry,
  NUMBER_SHAPE_SIGNS,
  NUMBER_SHAPE_VALUES,
} from '../../core/number-shapes';
import { packCutouts } from './number-shape-packing';
import { worksheetPages } from './number-shape-sheets';

describe('Number shape print layouts', () => {
  it.each([10, 20, 24.5, 40])('packs every piece at %i mm with safe margins and gaps', (unitMm) => {
    const set = defaultNumberShapeSettings();
    set.unitMm = unitMm;
    set.signs = { lt: 2, eq: 1, gt: 3 };
    const pages = packCutouts(set);
    for (const page of pages) {
      for (const [i, piece] of page.entries()) {
        const { x, y, width, height, value, orientation } = piece;
        const size = value ? numberShapeGeometry(value, orientation) : { width: 2, height: 2 };
        expect([width, height]).toEqual([size.width * unitMm, size.height * unitMm]);
        expect(x).toBeGreaterThanOrEqual(8);
        expect(y).toBeGreaterThanOrEqual(8);
        expect(x + width).toBeLessThanOrEqual(202);
        expect(y + height).toBeLessThanOrEqual(289);
        for (const other of page.slice(0, i)) {
          expect(
            x + width + 3 <= other.x ||
              other.x + other.width + 3 <= x ||
              y + height + 3 <= other.y ||
              other.y + other.height + 3 <= y,
          ).toBe(true);
        }
      }
    }
    const pieces = pages.flat();
    for (const n of NUMBER_SHAPE_VALUES)
      expect(pieces.filter((p) => p.value === n)).toHaveLength(set.counts[n - 1]);
    for (const sign of NUMBER_SHAPE_SIGNS)
      expect(pieces.filter((p) => p.sign === sign)).toHaveLength(set.signs[sign]);
    if (unitMm === 20) {
      expect(pages).toHaveLength(2);
      expect(pieces.some((p) => p.orientation === 'horizontal')).toBe(true);
    }
  });

  it('prints no blank pages for an empty order', () => {
    const set = defaultNumberShapeSettings();
    set.counts.fill(0);
    expect(packCutouts({ ...set, signs: { lt: 0, eq: 0, gt: 0 } })).toEqual([]);
  });

  it('paginates twenty full-size 10 outlines even at the maximum scale', () => {
    const tasks = Array(20).fill({ kind: 'find', a: 10, answer: 10 });
    const pages = worksheetPages(tasks, 40);
    expect(pages).toHaveLength(10);
    expect(pages.flatMap((page) => page.flatMap((row) => row.tasks))).toEqual(tasks);
    for (const page of pages) expect(page[0].height).toBeGreaterThan(200);
  });
});
