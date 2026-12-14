import { describe, expect, it } from 'vitest';
import { paperLayout } from './paper-layout';
import { DEFAULTS, parseOptions, type PaperOptions } from './paper-options';

const layout = (changes: Partial<PaperOptions>) => paperLayout({ ...DEFAULTS, ...changes });

describe('paper layout in millimetres', () => {
  it('fits only whole cells and centres the grid between the margins', () => {
    const { width, height, main, bold } = layout({ cell: 7.5 });
    const columns = main.filter((line) => line.x1 === line.x2);
    const rows = main.filter((line) => line.y1 === line.y2);
    expect(columns).toHaveLength(1 + Math.floor((width - 20) / 7.5));
    expect(rows).toHaveLength(1 + Math.floor((height - 20) / 7.5));
    expect(bold).toHaveLength(0);
    expect(columns[0].x1).toBeGreaterThanOrEqual(10);
    expect(columns[0].x1).toBe(width - columns.at(-1)!.x1);
    expect(rows[0].y1).toBeGreaterThanOrEqual(10);
    expect(rows[0].y1).toBe(height - rows.at(-1)!.y1);
    expect(columns[1].x1 - columns[0].x1).toBe(7.5);
    expect(rows[1].y1 - rows[0].y1).toBe(7.5);
  });

  it('uses the same intersections for dots and every Nth bold rule', () => {
    const { dots, main } = layout({ kind: 'dots' });
    expect(main).toHaveLength(0);
    expect(dots).toHaveLength(39 * 56);
    expect(dots[0]).toEqual({ x: 10, y: 11 });
    expect(dots.at(-1)).toEqual({ x: 200, y: 286 });
    const { bold } = layout({ boldGrid: true, every: 4 });
    expect(bold.filter((line) => line.x1 === line.x2).map((line) => line.x1)).toEqual([
      10, 30, 50, 70, 90, 110, 130, 150, 170, 190,
    ]);
  });

  it('centres ruled lines below the header on landscape A5', () => {
    const { width, height, main, top, bottom } = layout({
      kind: 'ruled',
      size: 'A5',
      orientation: 'landscape',
      spacing: 9,
      header: true,
    });
    expect([width, height]).toEqual([210, 148]);
    expect(main).toHaveLength(13);
    expect(top - 14).toBe(height - bottom);
    expect(main[0]).toEqual({ x1: 10, y1: 27, x2: 200, y2: 27 });
    expect(main.at(-1)?.y2).toBe(135);
  });

  it.each([45, 65, 85])('clips %i° guides on both sides without crossing a gap', (angle) => {
    const { main, guides } = layout({
      kind: 'slanted',
      angle,
      row: 17,
      gap: 6,
      slantSpacing: 6,
      margin: 11,
    });
    const first = main[0].y1;
    expect(main[1].y1).toBe(first + 17);
    expect(main[2].y1).toBe(first + 23);
    expect(guides.length).toBeGreaterThan(0);
    expect(guides.some((line) => line.x1 === 11)).toBe(true);
    if (angle === 45) expect(guides.some((line) => line.x2 === 199)).toBe(true);
    for (const { x1, y1, x2, y2 } of guides) {
      const band = Math.floor((y1 - first) / 23);
      expect(x1).toBeGreaterThanOrEqual(11);
      expect(x2).toBeLessThanOrEqual(199);
      expect(y2).toBeGreaterThanOrEqual(first + band * 23 - 1e-8);
      expect(y1).toBeLessThanOrEqual(first + band * 23 + 17);
      expect((Math.atan2(y1 - y2, x2 - x1) * 180) / Math.PI).toBeCloseTo(angle, 6);
    }
  });

  it('keeps outer helpers inside the margins and always includes a middle rule on triple paper', () => {
    const { main, dashed, guides, top, bottom } = layout({
      kind: 'triple',
      helpers: true,
      middle: false,
      margin: 30,
      row: 10,
      gap: 6,
    });
    expect(dashed).toHaveLength(main.length / 2);
    expect(dashed[0].y1).toBe(main[0].y1 + 5);
    expect(guides).toHaveLength(main.length);
    expect(guides.every((line) => line.y1 === line.y2)).toBe(true);
    expect(guides[0].y1).toBe(top);
    expect(guides.at(-1)?.y2).toBe(bottom);
    expect(top).toBeGreaterThanOrEqual(30);
    expect(top).toBe(297 - bottom);
    expect(layout({ kind: 'slanted', middle: false }).dashed).toEqual([]);
  });
});

describe('saved paper options', () => {
  it('clamps numeric ranges and rounds to the field step', () => {
    expect(
      parseOptions(
        JSON.stringify({
          cell: 7.3,
          spacing: 3,
          margin: -3,
          row: 90,
          angle: 95,
          gap: 0,
          pages: 200,
          slantSpacing: -1,
        }),
      ),
    ).toEqual({
      ...DEFAULTS,
      cell: 7.5,
      spacing: 6,
      margin: 0,
      row: 20,
      angle: 85,
      gap: 2,
      pages: 20,
      slantSpacing: 4,
    });
  });

  it('ignores corrupt data, non-finite numbers, incorrect types and unknown choices', () => {
    for (const raw of [
      null,
      '{',
      'null',
      '[]',
      '42',
      '{"pages":1e999}',
      '{"colour":"url(#x)","kind":"bad","size":"A0","thickness":1,"middle":"false","row":"10"}',
    ]) {
      expect(parseOptions(raw)).toEqual(DEFAULTS);
    }
    const custom = { ...DEFAULTS, kind: 'dots', thickness: 0.5, pages: 3, header: true };
    expect(parseOptions(JSON.stringify(custom))).toEqual(custom);
  });
});
