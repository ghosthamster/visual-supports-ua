import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { describe, expect, it } from 'vitest';
import { CARD_SETS_PRESETS, CARD_SETS_PRINT_SETTINGS_KEY } from './card-sets.data';
import { CARD_SETS_ROUTES } from './card-sets.routes';
import { WHO_IS_HERE, WHO_IS_HERE_AFTER, whoIsHereLayout } from './who-is-here';

describe('«Хто сьогодні в класі»', () => {
  it('has an address of its own and stands after an existing set', () => {
    const ids = CARD_SETS_PRESETS.map(({ id }) => id);
    expect(ids).not.toContain(WHO_IS_HERE.id);
    expect(ids).toContain(WHO_IS_HERE_AFTER);
  });

  it('gives every child a place in both halves, with room round a card of at least 28 mm', () => {
    for (let children = 4; children <= 12; children++) {
      const { columns, card, place, photo } = whoIsHereLayout(children);
      const rows = Math.ceil(children / columns);
      expect(Math.min(card.width, card.height)).toBeGreaterThanOrEqual(28);
      expect(place.width - card.width).toBe(2);
      expect(place.height - card.height).toBe(2);
      expect(photo.width).toBeLessThan(card.width);
      expect(photo.height).toBeLessThan(card.height);
      // 110 mm inside the frame of a half; 27 mm of its 174 mm belong to its picture and words.
      expect(rows * place.height + (rows - 1)).toBeLessThanOrEqual(110);
      expect(columns * place.width + (columns - 1)).toBeLessThanOrEqual(174 - 2 - 27);
    }
  });

  it('prints a place in both halves and a card for each child, and stores nothing', async () => {
    localStorage.clear();
    localStorage.setItem(CARD_SETS_PRINT_SETTINGS_KEY, JSON.stringify({ letterCase: 'asTyped' }));
    TestBed.configureTestingModule({
      providers: [provideRouter([{ path: 'sets', children: CARD_SETS_ROUTES }])],
    });
    const harness = await RouterTestingHarness.create('/sets/who-is-here');
    const el = harness.routeNativeElement!;
    const before = JSON.stringify(localStorage);
    const count = (selector: string) => el.querySelectorAll(selector).length;
    expect([count('.zone--here .place'), count('.zone--away .place'), count('.card')]).toEqual([
      12, 12, 12,
    ]);
    // The letters are those of the printed card sets.
    expect([...el.querySelectorAll('.zone-name')].map((zone) => zone.textContent!.trim())).toEqual([
      'У школі',
      'Не в\u00a0школі',
    ]);

    const select = el.querySelector('select')!;
    select.selectedIndex = 1;
    select.dispatchEvent(new Event('change'));
    await harness.fixture.whenStable();
    expect([count('.zone--here .place'), count('.zone--away .place'), count('.card')]).toEqual([
      5, 5, 5,
    ]);
    expect(JSON.stringify(localStorage)).toBe(before);
    expect(count('input')).toBe(0);
  });
});
