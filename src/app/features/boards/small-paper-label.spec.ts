import { filledCardText, smallPaperLabel, type CardText } from './small-paper-label';

const card = (patch: Partial<CardText>): CardText => ({
  size: 'M',
  cardMm: 48,
  font: 'Nunito',
  label: '',
  heading: '',
  labelOnly: false,
  scale: 0.673,
  ...patch,
});
/** Real size on paper. */
const printed = (pt: number | undefined) => pt! * 0.673;

describe('smallPaperLabel', () => {
  it('prints ordinary labels and headings at 9 pt or more', () => {
    for (const [size, cardMm] of [
      ['S', 35],
      ['M', 48],
      ['L', 64],
      ['XL', 80],
    ] as const) {
      const { labelPt, headingPt } = smallPaperLabel(
        card({ size, cardMm, label: 'ВОДА', heading: 'ПОТІМ' }),
      );
      expect(printed(labelPt)).toBeGreaterThanOrEqual(8.99);
      expect(printed(headingPt)).toBeGreaterThanOrEqual(8.99);
    }
  });

  it('never goes below the scaled A4 size', () => {
    const label = 'дуже довгий підпис, який займає багато рядків на найменшій картці '.repeat(2);
    expect(printed(smallPaperLabel(card({ size: 'S', cardMm: 35, label })).labelPt)).toBeCloseTo(
      8.5 * 0.673,
    );
    const xl = smallPaperLabel(
      card({ size: 'XL', cardMm: 80, label: 'взяти теплу ковдру, шапку' }),
    );
    expect(xl.labelPt).toBeGreaterThanOrEqual(15);
  });

  it('leaves a missing label and a two-line heading alone', () => {
    const heading = 'СПОЧАТКУ ТРЕБА ПРИБРАТИ ІГРАШКИ НА МІСЦЕ';
    expect(smallPaperLabel(card({ heading }))).toEqual({
      labelPt: undefined,
      headingPt: undefined,
    });
  });
});

describe('filledCardText', () => {
  const text = (cardMm: number, scale: number, label: string) =>
    filledCardText({ cardMm, scale, label, heading: '', font: 'Nunito', labelOnly: false });

  it('takes a third line rather than smaller letters than on an ordinary card', () => {
    const label = 'погратися з друзями на майданчику';
    expect(text(60, 1, label).labelPt).toBeGreaterThan(12);
    expect(text(97, 1, label).labelPt).toBeGreaterThan(18);
  });

  it('leaves the picture its room under a very long label', () => {
    const label = 'йти до шкільної бібліотеки разом із вчителькою по нову книжку';
    expect(text(92, 1, label).labelPt).toBeGreaterThanOrEqual(15);
    // 10.5 pt is the label of the M card that this board used before.
    expect(text(55, 0.673, label).labelPt).toBeGreaterThanOrEqual(10.5);
  });
});
