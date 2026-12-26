import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ARASAAC_ATTRIBUTION } from '../../core/models';
import { CARD_SET_CHANGES_KEY, loadCardSet, saveCardSet } from './card-set-changes';
import {
  CARD_SETS_PRESETS,
  CARD_SETS_PRINT_SETTINGS_KEY,
  resolvePresetCards,
} from './card-sets.data';
import { CHECK_SCHEDULE } from './check-schedule';
import { WHO_IS_HERE } from './who-is-here';
import { CARD_SETS_ROUTES } from './card-sets.routes';

/** The dictionary is large: on a busy machine it takes seconds. Only a failure waits so long. */
const DICTIONARY = { timeout: 15_000 };

/** Printed kits with a page of their own. */
const KITS: readonly string[] = [WHO_IS_HERE.id, CHECK_SCHEDULE.id];
const ALL = CARD_SETS_PRESETS.length + KITS.length;

describe('Card sets feature', { timeout: 40_000 }, () => {
  let harness: RouterTestingHarness;

  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      providers: [provideRouter([{ path: 'sets', children: CARD_SETS_ROUTES }])],
    }).compileComponents();
    harness = await RouterTestingHarness.create();
  });

  it('renders all preset sets on /sets with 4 lazy crossorigin preview images each', async () => {
    await harness.navigateByUrl('/sets');
    const el = harness.routeNativeElement as HTMLElement;

    const tiles = Array.from(el.querySelectorAll<HTMLAnchorElement>('.set-tile'));
    expect(tiles).toHaveLength(ALL);

    for (const tile of tiles) {
      if (KITS.includes(tile.pathname.split('/').pop()!)) continue;
      const imgs = Array.from(tile.querySelectorAll<HTMLImageElement>('img'));
      expect(imgs).toHaveLength(4);
      for (const img of imgs) {
        expect(img.getAttribute('crossorigin')).toBe('anonymous');
        expect(img.getAttribute('loading')).toBe('lazy');
      }
    }
  });

  it('filters the list by title or card word, says how many were found and offers a reset', async () => {
    await harness.navigateByUrl('/sets');
    const el = harness.routeNativeElement as HTMLElement;
    const search = el.querySelector<HTMLInputElement>('input[type=search]')!;
    const tiles = () => el.querySelectorAll('.set-tile');
    expect(el.textContent).toContain(`Наборів: ${ALL}`);

    search.value = CARD_SETS_PRESETS[0].titleUk.toUpperCase();
    search.dispatchEvent(new Event('input'));
    await harness.fixture.whenStable();
    expect(tiles().length).toBeGreaterThan(0);
    expect(tiles().length).toBeLessThan(ALL);
    expect(el.textContent).toContain('Знайдено наборів');

    search.value = 'ДОПОМОЖИ';
    search.dispatchEvent(new Event('input'));
    await harness.fixture.whenStable();
    expect(el.querySelector('.tile-title')?.textContent).toBe('Прохання');

    search.value = 'qqqqqqqq';
    search.dispatchEvent(new Event('input'));
    await harness.fixture.whenStable();
    expect(tiles()).toHaveLength(0);
    expect(el.querySelector('.sets-empty')?.textContent).toContain('Наборів не знайдено');

    el.querySelector<HTMLButtonElement>('.sets-empty button')!.click();
    await harness.fixture.whenStable();
    expect(tiles()).toHaveLength(ALL);

    // A set of its own, found also by what a teacher may call it.
    search.value = 'ранкове коло відсутні';
    search.dispatchEvent(new Event('input'));
    await harness.fixture.whenStable();
    expect(tiles()).toHaveLength(1);
    expect(tiles()[0].getAttribute('href')).toBe('/sets/who-is-here');

    search.value = 'картка переходу';
    search.dispatchEvent(new Event('input'));
    await harness.fixture.whenStable();
    expect(tiles()).toHaveLength(1);
    expect(tiles()[0].getAttribute('href')).toBe('/sets/check-schedule');
  });

  it('says how many chosen cards would be printed without a picture, until the pictures arrive', async () => {
    await harness.navigateByUrl('/sets/requests');
    const el = harness.routeNativeElement as HTMLElement;
    const note = () => el.querySelector('#missing-note')!.textContent!.trim();
    const print = () => el.querySelector('.print-action-btn')!;
    const pictures = () => el.querySelectorAll('.print-card-img');
    const say = (index: number, type: 'error' | 'load') => {
      pictures()[index].dispatchEvent(new Event(type));
      harness.detectChanges();
    };
    expect(note()).toBe('');
    expect(print().getAttribute('aria-describedby')).toBe('print-hint');

    say(0, 'error');
    const announced = el.querySelector('#missing-note [role=status]')!;
    const changes = new MutationObserver(() => undefined);
    changes.observe(announced, { characterData: true, childList: true, subtree: true });
    say(1, 'error');
    // The number changes with every picture, the announcement does not.
    expect(changes.takeRecords()).toEqual([]);
    changes.disconnect();
    expect(note()).toBe(
      'Малюнки цього набору ще не завантажені: 2 із 12. Щоб картки були з малюнками, відкрийте набір з інтернетом.',
    );
    expect(print().getAttribute('aria-describedby')).toBe('missing-note print-hint');
    expect(print().hasAttribute('disabled')).toBe(false);

    // Only the cards chosen for print count.
    el.querySelector<HTMLButtonElement>('.card-tile')!.click();
    harness.detectChanges();
    expect(note()).toContain('1 із 11');

    // The picture of the card switched off is not counted when it returns after the network does.
    window.dispatchEvent(new Event('online'));
    harness.detectChanges();
    expect(note()).toContain('1 із 11');
    say(0, 'load');
    expect(note()).toBe('');
    el.querySelector<HTMLButtonElement>('.card-tile')!.click();
    harness.detectChanges();
    expect(note()).toBe('');
  });

  it('toggles cards on and off and updates selected count and print cards', async () => {
    await harness.navigateByUrl('/sets/requests');
    const el = harness.routeNativeElement as HTMLElement;

    const cardButtons = Array.from(el.querySelectorAll<HTMLButtonElement>('.card-tile'));
    expect(cardButtons).toHaveLength(12);
    expect(el.querySelectorAll('.print-only .print-card')).toHaveLength(12);
    expect(el.querySelector('.summary-badge')?.textContent).toContain('Обрано 12 із 12');

    // Toggle first card off
    cardButtons[0]?.click();
    harness.detectChanges();

    expect(cardButtons[0]?.getAttribute('aria-pressed')).toBe('false');
    expect(el.querySelector('.summary-badge')?.textContent).toContain('Обрано 11 із 12');
    expect(el.querySelectorAll('.print-only .print-card')).toHaveLength(11);

    // Toggle first card back on
    cardButtons[0]?.click();
    harness.detectChanges();

    expect(cardButtons[0]?.getAttribute('aria-pressed')).toBe('true');
    expect(el.querySelectorAll('.print-only .print-card')).toHaveLength(12);
  });

  it('searches VOCABULARY_UK by label and alias and adds a word to the set', async () => {
    await harness.navigateByUrl('/sets/requests');
    const el = harness.routeNativeElement as HTMLElement;

    const input = el.querySelector<HTMLInputElement>('.search-input');
    expect(input).not.toBeNull();

    // Search by alias ("сирена" -> "повітряна тривога")
    input!.value = 'сирена';
    input!.dispatchEvent(new Event('input'));
    harness.detectChanges();

    // The dictionary is a lazy chunk: the first search shows a loading line, then the results.
    expect(el.textContent).toContain('Завантажуємо словник');
    await vi.waitFor(() => {
      harness.detectChanges();
      expect(el.querySelectorAll('.search-result-btn').length).toBeGreaterThan(0);
    }, DICTIONARY);
    expect(el.textContent).not.toContain('Завантажуємо словник');
    const results = Array.from(el.querySelectorAll<HTMLButtonElement>('.search-result-btn'));
    const alarmResult = results.find((btn) => btn.textContent?.includes('повітряна тривога'));
    expect(alarmResult).toBeDefined();

    // Add it — 12 -> 13 cards, which paginates M (3x4) into 2 A4 sheets
    alarmResult!.click();
    harness.detectChanges();

    expect(el.querySelectorAll('.card-tile')).toHaveLength(13);
    expect(el.querySelectorAll('.print-only app-print-sheet')).toHaveLength(2);
    expect(el.querySelector('.summary-badge')?.textContent).toContain('Обрано 13 із 13');
    expect(el.querySelector('.summary-badge')?.textContent).toContain('2 арк. A4');
  });

  it('finds a word by a misspelling or a Russianism without showing it as a synonym', async () => {
    await harness.navigateByUrl('/sets/requests');
    const el = harness.routeNativeElement as HTMLElement;
    const search = async (text: string, word: string) => {
      const input = el.querySelector<HTMLInputElement>('.search-input')!;
      input.value = text;
      input.dispatchEvent(new Event('input'));
      return vi.waitFor(() => {
        harness.detectChanges();
        const found = [...el.querySelectorAll('.search-result-btn')].find(
          (btn) => btn.querySelector('.result-word')?.textContent === word,
        );
        expect(found).toBeDefined();
        return found!;
      }, DICTIONARY);
    };

    expect((await search('човник', 'човен')).textContent).toContain('синонім: човник');
    expect((await search('лодка', 'човен')).querySelector('.result-alias')).toBeNull();
  });

  it('renders attribution footer and crop marks on every paginated A4 PrintSheet', async () => {
    await harness.navigateByUrl('/sets/requests');
    const el = harness.routeNativeElement as HTMLElement;

    // Default M (3x4 = 12) -> 1 sheet
    expect(el.querySelectorAll('.print-only app-print-sheet')).toHaveLength(1);

    // Switch card size to L (2x3 = 6) -> 12 cards become 2 sheets
    const sizeLButton = Array.from(el.querySelectorAll<HTMLButtonElement>('.seg-btn')).find((btn) =>
      btn.textContent?.includes('L (2×3)'),
    );
    expect(sizeLButton).toBeDefined();
    sizeLButton!.click();
    harness.detectChanges();

    const sheets = Array.from(el.querySelectorAll('.print-only app-print-sheet'));
    expect(sheets).toHaveLength(2);

    for (const sheet of sheets) {
      const footer = sheet.querySelector('.print-attribution');
      expect(footer?.textContent).toContain(ARASAAC_ATTRIBUTION);
      expect(sheet.querySelectorAll('.crop-mark')).toHaveLength(4);
      expect(sheet.querySelectorAll('.print-card')).toHaveLength(6);
    }
  });

  it('supports keyring hole-punch circles and Fitzgerald coloured borders', async () => {
    await harness.navigateByUrl('/sets/requests');
    const el = harness.routeNativeElement as HTMLElement;

    expect(el.querySelectorAll('.print-only .keyring-hole')).toHaveLength(0);
    expect(el.querySelector('.fitzgerald-legend')).toBeNull();

    const switches = Array.from(el.querySelectorAll<HTMLButtonElement>('button[role="switch"]'));
    const borderSwitch = switches[0];
    const keyringSwitch = switches[1];

    borderSwitch?.click();
    keyringSwitch?.click();
    harness.detectChanges();

    expect(el.querySelector('.fitzgerald-legend')).not.toBeNull();
    expect(el.querySelectorAll('.legend-chip')).toHaveLength(5);
    expect(el.querySelectorAll('.print-only .print-card.has-colored-border')).toHaveLength(12);
    expect(el.querySelectorAll('.print-only .keyring-hole')).toHaveLength(12);
    expect(el.querySelectorAll('.screen-keyring-hole')).toHaveLength(12);

    // Each printed sheet carries a colour legend of the groups used on it.
    const legend = el.querySelector('.print-only .print-legend');
    expect(legend).not.toBeNull();
    expect(legend?.textContent).toContain('Прохання');
  });

  it('remembers print settings between visits and the changed cards of each set', async () => {
    await harness.navigateByUrl('/sets/requests');
    const el = harness.routeNativeElement as HTMLElement;

    Array.from(el.querySelectorAll<HTMLButtonElement>('.seg-btn'))
      .find((btn) => btn.textContent?.includes('L (2×3)'))!
      .click();
    el.querySelectorAll<HTMLButtonElement>('button[role="switch"]')[0]?.click();
    el.querySelector<HTMLButtonElement>('.card-tile')!.click();
    harness.detectChanges();

    const stored = JSON.parse(localStorage.getItem(CARD_SETS_PRINT_SETTINGS_KEY) ?? '{}');
    expect(stored.size).toBe('L');
    expect(stored.coloredBorder).toBe(true);

    // A fresh visit restores the settings and the cards; another set is as it was.
    await harness.navigateByUrl('/sets');
    await harness.navigateByUrl('/sets/requests');
    const fresh = harness.routeNativeElement as HTMLElement;
    const active = fresh.querySelector('.seg-btn.is-active .seg-main');
    expect(active?.textContent).toContain('L (2×3)');
    expect(fresh.querySelector('.fitzgerald-legend')).not.toBeNull();
    expect(fresh.querySelectorAll('.card-tile[aria-pressed="true"]')).toHaveLength(11);
    expect(fresh.querySelectorAll('.print-only .print-card')).toHaveLength(11);
    await harness.navigateByUrl('/sets/emotions');
    const other = harness.routeNativeElement as HTMLElement;
    expect(other.querySelectorAll('.card-tile[aria-pressed="false"]')).toHaveLength(0);
  });

  it('brings the ready set back, and the changes too after a wrong tap', async () => {
    localStorage.setItem(
      CARD_SET_CHANGES_KEY,
      JSON.stringify({ requests: { added: ['кіт'], off: ['ще', 'кіт'] } }),
    );
    await harness.navigateByUrl('/sets/requests');
    const el = harness.routeNativeElement as HTMLElement;
    const reset = el.querySelector<HTMLButtonElement>('.reset-btn')!;
    const badge = () => el.querySelector('.summary-badge')?.textContent;
    expect(badge()).toContain('Обрано 11 із 13');
    expect(reset.textContent).toContain('Повернути початковий набір');

    reset.click();
    harness.detectChanges();
    expect(badge()).toContain('Обрано 12 із 12');
    expect(localStorage.getItem(CARD_SET_CHANGES_KEY)).toBeNull();
    expect(reset.textContent).toContain('Повернути мої зміни');

    reset.click();
    harness.detectChanges();
    expect(badge()).toContain('Обрано 11 із 13');
    expect(JSON.parse(localStorage.getItem(CARD_SET_CHANGES_KEY)!)).toEqual({
      requests: { added: ['кіт'], off: ['ще', 'кіт'] },
    });

    // The way back ends with the next change.
    reset.click();
    harness.detectChanges();
    const first = el.querySelector<HTMLButtonElement>('.card-tile')!;
    first.click();
    first.click();
    harness.detectChanges();
    expect(reset.classList).toContain('is-idle');
  });

  it('keeps changes of a set with captions by the dictionary word', async () => {
    const rules = CARD_SETS_PRESETS.find((set) => set.id === 'class-rules')!;
    await harness.navigateByUrl('/sets/class-rules');
    const el = harness.routeNativeElement as HTMLElement;
    const first = el.querySelector<HTMLButtonElement>('.card-tile')!;
    expect(first.getAttribute('aria-label')).toContain('Слухаємо одне одного');
    expect(el.querySelector('.print-only .print-card-label')?.textContent?.trim()).toBe(
      'СЛУХАЄМО ОДНЕ ОДНОГО',
    );
    first.click();
    expect(JSON.parse(localStorage.getItem(CARD_SET_CHANGES_KEY)!)).toEqual({
      'class-rules': { added: [], off: ['слухати'] },
    });
    expect(loadCardSet(rules, localStorage)[0]).toMatchObject({
      label: 'Слухаємо одне одного',
      enabled: false,
    });
  });

  it('opens a set in spite of damaged or foreign stored changes', async () => {
    const { requests } = Object.fromEntries(CARD_SETS_PRESETS.map((set) => [set.id, set]));
    const ready = resolvePresetCards(requests);
    for (const stored of [
      '{',
      'null',
      '[]',
      '5',
      '{"requests":null}',
      '{"requests":[1]}',
      '{"requests":{"added":"кіт","off":7}}',
      '{"requests":{"added":[null,{},"немає такого слова","ще"],"off":[3,"кіт"]}}',
    ]) {
      localStorage.setItem(CARD_SET_CHANGES_KEY, stored);
      expect(loadCardSet(requests, localStorage), stored).toEqual(ready);
    }
    expect(loadCardSet(requests, null)).toEqual(ready);
    // Saving over a damaged value works too.
    localStorage.setItem(CARD_SET_CHANGES_KEY, '{');
    saveCardSet(requests, [{ ...ready[0], enabled: false }, ...ready.slice(1)], localStorage);
    expect(loadCardSet(requests, localStorage)[0].enabled).toBe(false);
  });

  it.each([
    ['QuotaExceededError', 'закінчилося місце'],
    ['SecurityError', 'не дозволяє зберігати'],
  ])('says so when the changes are not kept (%s), and goes on working', async (name, reason) => {
    await harness.navigateByUrl('/sets/requests');
    const el = harness.routeNativeElement as HTMLElement;
    const tiles = el.querySelectorAll<HTMLButtonElement>('.card-tile');
    const error = () => el.querySelector('.save-error')?.textContent;
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('no', name);
    });
    try {
      tiles[0].click();
      harness.detectChanges();
      expect(error()).toContain(reason);
      expect(tiles[0].getAttribute('aria-pressed')).toBe('false');
      expect(el.querySelectorAll('.print-only .print-card')).toHaveLength(11);
    } finally {
      full.mockRestore();
    }
    tiles[1].click();
    harness.detectChanges();
    expect(error()).toBeUndefined();
    expect(JSON.parse(localStorage.getItem(CARD_SET_CHANGES_KEY)!).requests.off).toHaveLength(2);
  });

  it('says so in a browser without storage only when there is something to keep', () => {
    const { requests } = Object.fromEntries(CARD_SETS_PRESETS.map((set) => [set.id, set]));
    const ready = resolvePresetCards(requests);
    expect(saveCardSet(requests, ready, null)).toBe('');
    const changed = ready.map((card) => ({ ...card, enabled: false }));
    expect(saveCardSet(requests, changed, null)).toContain('не збережено');
  });

  it('shows a not-found state for an unknown set id', async () => {
    await harness.navigateByUrl('/sets/nonexistent-set');
    const el = harness.routeNativeElement as HTMLElement;
    expect(el.querySelector('.not-found')?.textContent).toContain('Набір не знайдено');

    const router = TestBed.inject(Router);
    expect(router.url).toBe('/sets/nonexistent-set');
  });
});
