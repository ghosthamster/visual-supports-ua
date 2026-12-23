import { describe, expect, it } from 'vitest';
import { STROKE_LETTERS } from './stroke-letters';
import { dashesFor, pointAt, strokeSegments, writeText, writtenWidth } from './stroke-text';
import { METRICS } from './tracing';

const LOWER = 'абвгґдеєжзиіїйклмнопрстуфхцчшщьюя';
const UPPER = LOWER.toLocaleUpperCase('uk-UA');
const fontWidth = (word: string) => word.length;

function inkOf(ch: string) {
  const [, , , ...strokes] = STROKE_LETTERS.get(ch)!;
  const points = strokes.flatMap((stroke) =>
    strokeSegments(stroke).flatMap((segment) =>
      Array.from({ length: 21 }, (_, i) => pointAt(segment, i / 20)),
    ),
  );
  const xs = points.map(({ x }) => x);
  const ys = points.map(({ y }) => y);
  return {
    left: Math.min(...xs),
    right: Math.max(...xs),
    top: Math.min(...ys),
    bottom: Math.max(...ys),
  };
}

describe('stroke letters', () => {
  it('cover the alphabet in both cases, the digits, the apostrophe, the hyphen and the space', () => {
    expect(LOWER).toHaveLength(33);
    for (const ch of LOWER + UPPER + '0123456789’- ') {
      expect(STROKE_LETTERS.has(ch), ch).toBe(true);
      if (ch !== ' ') expect(STROKE_LETTERS.get(ch)!.length, ch).toBeGreaterThan(3);
    }
  });

  it('hold only simple paths, one pen stroke each', () => {
    for (const [ch, [, , , ...strokes]] of STROKE_LETTERS) {
      for (const stroke of strokes) {
        expect(stroke, ch).toMatch(/^M(-?[\d.]+ -?[\d.]+)([LC]-?[\d.]+( -?[\d.]+)+)+$/u);
      }
    }
  });

  it('stay inside their box, and fill its width', () => {
    for (const [ch, [width]] of STROKE_LETTERS) {
      if (ch === ' ') continue;
      const ink = inkOf(ch);
      expect(ink.left, ch).toBeGreaterThanOrEqual(-1);
      expect(ink.left, ch).toBeLessThanOrEqual(3);
      expect(ink.right, ch).toBeLessThanOrEqual(width + 1);
      expect(ink.right, ch).toBeGreaterThanOrEqual(width - 3);
      // Half the width of the solid line comes on top.
      expect(ink.top - 4.5, ch).toBeGreaterThanOrEqual(100 - METRICS.accent * 100);
      expect(ink.bottom + 4.5, ch).toBeLessThanOrEqual(100 + METRICS.descender * 100);
    }
  });

  it('stand on common lines', () => {
    for (const ch of 'АБВГЕЖИІКЛМНОПРСТУХЧШЬЮЯ') {
      const { top, bottom } = inkOf(ch);
      expect(Math.abs(top), ch).toBeLessThanOrEqual(1);
      expect(Math.abs(bottom - 100), ch).toBeLessThanOrEqual(1);
    }
    for (const ch of 'авгежзиклмнопстхчшьюя') {
      const { top, bottom } = inkOf(ch);
      expect(Math.abs(top - 40), ch).toBeLessThanOrEqual(1);
      expect(Math.abs(bottom - 100), ch).toBeLessThanOrEqual(1);
    }
    for (const ch of 'рф') expect(inkOf(ch).bottom, ch).toBe(130);
  });
});

describe('written text', () => {
  const write = (text: string) => writeText(text, 16, 1.5, 1.8, fontWidth);

  it('marks the start of every letter, and draws the dots of ї apart from its strokes', () => {
    const { starts, dots, strokes, fontWords } = write('їжа');
    expect(starts).toHaveLength(3);
    expect(dots).toHaveLength(2);
    expect(strokes).toHaveLength(1 + 3 + 2);
    expect(fontWords).toEqual([]);
    // Too small for a mark.
    expect(write('’').starts).toEqual([]);
  });

  it('keeps the two dots of ї closer to each other than to those of the next letter', () => {
    for (const text of ['її', 'ЇЇ']) {
      const [first, second, next] = write(text).dots.map(({ x }) => x);
      expect(next - second, text).toBeGreaterThan((second - first) * 1.25);
    }
  });

  it('writes a word with an unknown character in the font and keeps the others', () => {
    const written = write('мама Anna-1');
    expect(written.fontWords.map(({ text }) => text)).toEqual(['Anna-1']);
    expect(written.starts).toHaveLength(4);
    expect(written.fontWords[0].x).toBeGreaterThan(writtenWidth('мама', fontWidth) * 16);
  });

  it('starts and ends every straight piece with a dash', () => {
    const [on, ...rest] = dashesFor([16, 8], 1.5, 1.8).split(' ').map(Number);
    expect(on).toBeGreaterThan(1);
    // Walk along the pattern: the corner at 16 mm and the end at 24 mm are inside dashes.
    const drawn = (at: number) => {
      let sum = 0;
      return [on, ...rest].findIndex((part) => (sum += part) > at) % 2 === 0;
    };
    for (const at of [0, 15.8, 16, 16.2, 23.9]) expect(drawn(at), String(at)).toBe(true);
    // A stroke shorter than two dashes is one line.
    expect(dashesFor([1.6], 1.5, 1.8).split(' ')).toHaveLength(2);
  });
});
