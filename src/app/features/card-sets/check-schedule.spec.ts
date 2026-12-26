import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { describe, expect, it } from 'vitest';
import type { SymbolRecord } from '../../core/models';
import { SymbolPicker } from '../symbols/symbol-picker';
import { arasaacImageUrl, CARD_SETS_PRESETS, resolveVocabularyEntry } from './card-sets.data';
import { CARD_SETS_ROUTES } from './card-sets.routes';
import { CHECK_SCHEDULE, CHECK_SCHEDULE_PICTURE } from './check-schedule';

describe('«Перевір розклад»', () => {
  it('has an address of its own and the picture of the dictionary', () => {
    expect(CARD_SETS_PRESETS.map(({ id }) => id)).not.toContain(CHECK_SCHEDULE.id);
    expect(resolveVocabularyEntry('розклад')?.arasaacId).toBe(CHECK_SCHEDULE_PICTURE);
  });

  it('puts one picture and the same words on every card, and gives the first picture back', async () => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [provideRouter([{ path: 'sets', children: CARD_SETS_ROUTES }])],
    });
    const harness = await RouterTestingHarness.create('/sets/check-schedule');
    const el = harness.routeNativeElement!;
    const before = JSON.stringify(localStorage);
    const pictures = () =>
      [...el.querySelectorAll<HTMLImageElement>('.card img')].map((i) => i.src);
    const button = (name: string) =>
      [...el.querySelectorAll('button')].find((b) => b.textContent!.trim() === name);

    expect(el.querySelectorAll('.card--pocket')).toHaveLength(1);
    expect(pictures()).toEqual(Array(9).fill(arasaacImageUrl(CHECK_SCHEDULE_PICTURE)));
    expect(new Set([...el.querySelectorAll('.card')].map((c) => c.textContent!.trim())).size).toBe(
      1,
    );
    expect(button('Повернути малюнок розкладу')).toBeUndefined();

    const own = {
      id: 'arasaac:1',
      source: 'arasaac',
      labelUk: 'потяг',
      imageUrl: arasaacImageUrl(1),
    } as SymbolRecord;
    const picker: SymbolPicker = harness.fixture.debugElement.query(
      By.directive(SymbolPicker),
    ).componentInstance;
    picker.picked.emit(own);
    await harness.fixture.whenStable();
    expect(pictures()).toEqual(Array(9).fill(arasaacImageUrl(1)));
    expect(el.querySelector('p[role=status]')!.textContent).toContain('«потяг»');
    expect(el.querySelector('.print-attribution')!.textContent).toContain('ARASAAC');

    // Under the teacher's own photo nobody else is named as its author.
    picker.picked.emit({ ...own, id: 'photo:1', source: 'photo', labelUk: 'мій знак' });
    await harness.fixture.whenStable();
    expect(el.querySelector('.print-attribution')).toBeNull();

    button('Повернути малюнок розкладу')!.click();
    await harness.fixture.whenStable();
    expect(pictures()).toEqual(Array(9).fill(arasaacImageUrl(CHECK_SCHEDULE_PICTURE)));
    expect(document.activeElement).toBe(button('Вибрати інший малюнок'));
    expect(JSON.stringify(localStorage)).toBe(before);
  });
});
