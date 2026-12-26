import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SymbolRecord } from '../../core/models';
import { SymbolLibraryService } from '../../core/services/symbol-library.service';
import { DaysUntil } from './days-until';

const record = (id: string, labelUk: string, attribution = 'ARASAAC'): SymbolRecord =>
  ({ id, labelUk, attribution, imageBlob: new Blob(['x']) }) as SymbolRecord;

describe('DaysUntil', () => {
  let fixture: ComponentFixture<DaysUntil>;
  let root: HTMLElement;
  const library = {
    acquireObjectUrl: vi.fn((symbol: SymbolRecord) => `blob:${symbol.id}`),
    releaseObjectUrl: vi.fn(),
  };
  const texts = (selector: string) =>
    Array.from(root.querySelectorAll(selector), (element) => element.textContent!.trim());

  async function choose(days: number): Promise<void> {
    const select = root.querySelector('select')!;
    select.value = String(days);
    select.dispatchEvent(new Event('change'));
    await fixture.whenStable();
  }

  async function pick(symbol: SymbolRecord): Promise<void> {
    const picker = fixture.debugElement.query((element) => element.name === 'app-symbol-picker');
    picker.triggerEventHandler('picked', symbol);
    await fixture.whenStable();
  }

  beforeEach(async () => {
    vi.clearAllMocks();
    TestBed.configureTestingModule({
      providers: [{ provide: SymbolLibraryService, useValue: library }],
    });
    fixture = TestBed.createComponent(DaysUntil);
    root = fixture.nativeElement;
    await fixture.whenStable();
  });
  afterEach(() => fixture.destroy());

  it('offers 3 to 14 days with the right form of the word', () => {
    expect(texts('.controls option')).toEqual([
      '3 дні',
      '4 дні',
      ...[5, 6, 7, 8, 9, 10, 11, 12, 13, 14].map((days) => `${days} днів`),
    ]);
    expect(root.querySelector('select')!.value).toBe('7');
  });

  it('counts down to 1, at most a week in a row', async () => {
    expect(texts('.day')).toEqual(['7', '6', '5', '4', '3', '2', '1']);
    await choose(3);
    expect(texts('.day')).toEqual(['3', '2', '1']);
    expect(root.querySelector('.advice')!.textContent).toContain('2 дні');
    await choose(14);
    expect(texts('.day')).toHaveLength(14);
    expect(texts('.day')[0]).toBe('14');
    expect(root.querySelector<HTMLElement>('.days')!.style.getPropertyValue('--columns')).toBe('7');
  });

  it('says what to tell the child after the first evening and after the last one', () => {
    const advice = root.querySelector('.advice')!.textContent!.replace(/\s+/g, ' ');
    expect(advice).toContain('Після першого вечора: 6 днів.');
    expect(advice).toContain('Коли закреслите останній день, скажіть: «Уже завтра».');
    // A box of a full week is too narrow for the whole name of the day.
    expect(advice).toContain('коротко написати день тижня: «пн»');
  });

  it('prints the word as it is, with the authors only of a pictogram', async () => {
    expect(root.querySelector('.picture img')).toBeNull();
    expect(root.querySelector('footer')).toBeNull();
    await pick(record('a', 'канікули'));
    expect(texts('.then, .caption')).toEqual(['Потім:', 'канікули']);
    expect(root.querySelector('.picture img')!.getAttribute('src')).toBe('blob:a');
    expect(root.querySelector('footer')!.textContent).toContain('ARASAAC');
    await pick(record('photo', 'бабуся', ''));
    expect(root.querySelector('footer')).toBeNull();
    expect(library.releaseObjectUrl).toHaveBeenCalledExactlyOnceWith('a');
  });

  it('makes the letters smaller for a long word', async () => {
    const size = () => parseFloat(root.querySelector<HTMLElement>('.caption')!.style.fontSize);
    await pick(record('a', 'свято'));
    const usual = size();
    await pick(record('b', 'сільськогосподарсько'.repeat(2)));
    expect(size()).toBeLessThan(usual);
  });
});
