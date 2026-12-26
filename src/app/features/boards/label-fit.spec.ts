import { TOPICS } from '../talk/topics';
import {
  emsForLines,
  fitLabel,
  textEms,
  textLines,
  widestWordEms,
  type LabelBox,
} from './label-fit';

const box = (over: Partial<LabelBox> = {}): LabelBox => ({
  widthMm: 26.4,
  font: 'Nunito',
  maxPt: 13,
  lines: 2,
  ...over,
});

describe('fitLabel', () => {
  it('keeps the largest size for a label that fits', () => {
    expect(fitLabel('вода', box())).toEqual({ pt: 13, lines: 1, fits: true });
  });

  it('shrinks for the longest word, not for the number of letters in all', () => {
    const long = fitLabel('температура', box({ maxPt: 12, lines: 3 }));
    expect(long.pt).toBeLessThan(12);
    expect(long).toMatchObject({ lines: 1, fits: true });
    expect(fitLabel('я не хочу їсти суп', box({ maxPt: 12, lines: 3 })).pt).toBe(12);
  });

  it('shrinks to two lines first and takes the third only below 9 pt', () => {
    const two = fitLabel('Кімната відпочинку', box());
    expect(two.lines).toBe(2);
    expect(two.pt).toBeGreaterThanOrEqual(9);
    const three = fitLabel('образотворче мистецтво і технології', box());
    expect(three).toMatchObject({ lines: 3, fits: true });
  });

  it('gives a wider column, a bigger size', () => {
    const label = 'мені потрібна перерва';
    expect(fitLabel(label, box({ widthMm: 41 })).pt).toBeGreaterThan(fitLabel(label, box()).pt);
  });

  it('counts wide letters and the wider font', () => {
    const word = 'фізкультура';
    const size = fitLabel(word, box()).pt;
    expect(fitLabel(word.toUpperCase(), box()).pt).toBeLessThan(size);
    expect(fitLabel(word, box({ font: 'Andika' })).pt).toBeLessThanOrEqual(size);
  });

  it('wraps after a hyphen, not at a no-break space, and ignores stress marks', () => {
    const narrow = box({ widthMm: 20, lines: 3 });
    expect(fitLabel('жовто-блакитний', narrow).lines).toBe(2);
    expect(fitLabel('дай\u00a0мені\u00a0воду', narrow).lines).toBe(1);
    expect(fitLabel('вода\u0301', narrow)).toEqual(fitLabel('вода', narrow));
  });

  it('shrinks instead of taking a third line where that is not allowed', () => {
    const label = 'ЖОВТО-БЛАКИТНИЙ ПРАПОР';
    const dense = box({ widthMm: 28.2, maxPt: 8 });
    expect(fitLabel(label, dense).lines).toBe(3);
    const two = fitLabel(label, { ...dense, maxLines: 2 });
    expect(two).toMatchObject({ lines: 2, fits: true });
    expect(two.pt).toBeGreaterThanOrEqual(7);
  });

  it('breaks after a slash between words, as the browser does', () => {
    const narrow = box({ widthMm: 40, maxPt: 13 });
    expect(fitLabel('допоможіть/зачекайте', narrow)).toEqual({ pt: 13, lines: 2, fits: true });
    expect(fitLabel('12/2', box({ widthMm: 8, maxPt: 13 })).lines).toBe(1);
  });

  it('says so when no size is enough, and stays readable', () => {
    expect(fitLabel('я'.repeat(60), box())).toEqual({ pt: 9, lines: 3, fits: false });
    expect(fitLabel('слово '.repeat(40), box({ maxPt: 8 }))).toMatchObject({ pt: 8, fits: false });
    expect(fitLabel('', box())).toEqual({ pt: 13, lines: 1, fits: true });
  });

  it('fits every ready talk-board word in the narrowest printed column', () => {
    const words = TOPICS.flatMap((topic) => topic.words);
    const cell = box({ widthMm: 25.4, maxPt: 12, lines: 3 });
    expect(words.filter((word) => !fitLabel(word, cell).fits)).toEqual([]);
  });
});

describe('emsForLines', () => {
  it('finds the narrowest box for each number of lines', () => {
    const text = 'взяти з собою теплу ковдру';
    expect(emsForLines(text, 'Nunito', 1)).toBeCloseTo(textEms(text, 'Nunito'), 1);
    for (const lines of [1, 2, 3, 4]) {
      const ems = emsForLines(text, 'Nunito', lines);
      expect(textLines(text, 'Nunito', ems)).toBeLessThanOrEqual(lines);
      if (ems > widestWordEms(text, 'Nunito')) {
        expect(textLines(text, 'Nunito', ems - 0.1)).toBeGreaterThan(lines);
      }
    }
  });

  it('never goes below the longest word', () => {
    expect(emsForLines('Їмо', 'Andika', 3)).toBe(widestWordEms('Їмо', 'Andika'));
  });
});
