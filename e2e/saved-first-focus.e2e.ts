import { expect, test } from './fixtures';

// A list shows its saved items first once it has some. When the first one arrives from another tab,
// the ready-made tiles must stay the same elements, so a keyboard user keeps their place.
const LISTS = [
  { url: '/stories', tile: '.template-tile', make: '.copy-template', saved: 'Збережені історії' },
  { url: '/keyrings', tile: '.preset-card', saved: 'Збережені набори' },
  { url: '/passports', tile: '.template-card', saved: 'Збережені паспорти' },
  { url: '/scales', tile: '.template-card', saved: 'Збережені шкали' },
  { url: '/talk', tile: '.topic', saved: 'Збережені дошки' },
  { url: '/', tile: '#ready ~ .templates app-template-tile button', saved: 'Збережені дошки' },
] as const satisfies readonly { url: string; tile: string; make?: string; saved: string }[];

for (const list of LISTS) {
  test(`${list.url}: a focused template keeps focus when the first saved item arrives`, async ({
    page,
    context,
  }) => {
    await page.goto(list.url);
    const heading = page.getByRole('heading', { name: list.saved, exact: true });
    const tiles = page.locator(list.tile);
    // Stories can show only six featured tiles. Cover a tile outside that group.
    const tile = list.url === '/stories' ? tiles.nth(6) : tiles.first();
    await expect(tile).toBeVisible();
    // Nothing saved yet: the templates come before the saved section.
    expect(
      await heading.evaluate((h, sel) => {
        const t = document.querySelector(sel)!;
        return !!(h.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_PRECEDING);
      }, list.tile),
    ).toBe(true);

    await tile.focus();
    await tile.evaluate((el) => el.setAttribute('data-same-node', 'yes'));

    // Another tab saves the first item.
    const other = await context.newPage();
    await other.goto(list.url);
    await other
      .locator('make' in list ? list.make : list.tile)
      .first()
      .click();
    await other.waitForURL((url) => url.pathname !== new URL(list.url, url).pathname);

    // This tab now lists the saved item first.
    await expect
      .poll(() =>
        heading.evaluate((h, sel) => {
          const t = document.querySelector(sel)!;
          return !!(h.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_FOLLOWING);
        }, list.tile),
      )
      .toBe(true);
    await expect(page.locator(`${list.tile}[data-same-node="yes"]`)).toBeFocused();
  });
}
