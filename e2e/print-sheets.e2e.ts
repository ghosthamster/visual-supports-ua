import { damagedLabels, expect, test } from './fixtures';
import { openPrinted, printedBoxes, storePrintedBoards, type PrintedBoard } from './print-boards';

const LONG_LABELS = ['образотворче мистецтво', 'взяти з собою теплу ковдру', 'температура'];

/** How much the A4 layout is scaled to fit A5. */
const A5_SCALE = 0.673;

test('A5 labels are 9 pt or more and whole, on cards of the same size', async ({ page }) => {
  test.slow(); // Opens 16 print pages.
  const boards: PrintedBoard[] = [
    { id: 'choice', type: 'choice', count: 3 },
    { id: 'choice-long', type: 'choice', count: 3, labels: LONG_LABELS },
    { id: 'choice-l', type: 'choice', count: 4, style: { symbolSize: 'L' } },
    {
      id: 'choice-contrast',
      type: 'choice',
      count: 3,
      style: { highContrast: true, fontFamily: 'Andika', labelPosition: 'above' },
    },
    { id: 'choice-lower', type: 'choice', count: 3, style: { letterCase: 'lower' } },
    { id: 'schedule', type: 'schedule', count: 4, headings: true, style: { showDoneColumn: true } },
    { id: 'token', type: 'token', count: 5 },
  ];
  await storePrintedBoards(
    page,
    boards.flatMap((board) => [
      board,
      { ...board, id: `${board.id}-a5`, style: { ...board.style, paperSize: 'a5' } },
    ]),
  );
  for (const { id } of boards) {
    await openPrinted(page, id);
    const a4 = await printedBoxes(page, '.symbol-card');
    await openPrinted(page, `${id}-a5`);
    const a5 = await printedBoxes(page, '.symbol-card');
    expect(a5, id).toHaveLength(a4.length);
    a5.forEach((card, i) => {
      expect(Math.abs(card.widthMm - a4[i].widthMm * A5_SCALE), id).toBeLessThan(0.3);
      expect(Math.abs(card.heightMm - a4[i].heightMm * A5_SCALE), id).toBeLessThan(0.3);
    });
    const small = (await printedBoxes(page, '.card-label, .card-heading')).filter((l) => l.pt < 9);
    expect(small, id).toEqual([]);
    expect(await damagedLabels(page, '.card-label'), id).toEqual([]);
  }
});

test('on the smallest A5 cards labels grow as far as the words allow', async ({ page }) => {
  const style = { symbolSize: 'S', paperSize: 'a5' } as const;
  await storePrintedBoards(page, [
    { id: 's', type: 'choice', count: 4, labels: ['вода', ...LONG_LABELS], style },
  ]);
  await openPrinted(page, 's');
  const labels = await printedBoxes(page, '.card-label');
  expect(labels[0].pt).toBe(9);
  // 5.7 pt is the A4 size (8.5 pt) scaled to A5.
  for (const label of labels) expect(label.pt, label.text).toBeGreaterThan(5.9);
  expect(await damagedLabels(page, '.card-label')).toEqual([]);
});
