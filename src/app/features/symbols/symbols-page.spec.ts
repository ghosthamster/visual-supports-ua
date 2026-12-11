import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { AppDb } from '../../core/db';
import type { SymbolRecord } from '../../core/models';
import { setupTestDb } from '../../core/services/test-db';
import { SymbolsPage } from './symbols-page';

function symbol(over: Partial<SymbolRecord>): SymbolRecord {
  return {
    id: 'arasaac:1',
    source: 'arasaac',
    sourceId: '1',
    labelUk: 'яблуко',
    keywords: [],
    attribution: '',
    ...over,
  };
}

describe('SymbolsPage', () => {
  let db: AppDb;
  let fixture: ComponentFixture<SymbolsPage>;
  let el: HTMLElement;

  async function settle() {
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 20));
    fixture.detectChanges();
  }
  const labels = () => [...el.querySelectorAll('.tile .cap')].map((cap) => cap.textContent?.trim());
  const click = async (selector: string, index = 0) => {
    el.querySelectorAll<HTMLElement>(selector)[index].click();
    await settle();
  };

  beforeEach(async () => {
    db = setupTestDb();
    URL.createObjectURL = vi.fn().mockReturnValue('blob:x');
    URL.revokeObjectURL = vi.fn();
    await db.symbols.bulkAdd([
      symbol({ id: 'arasaac:1', labelUk: 'яблуко', favourite: true }),
      symbol({ id: 'photo:1', source: 'photo', labelUk: 'дім' }),
      symbol({ id: 'arasaac:2', labelUk: 'вода' }),
    ]);
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    fixture = TestBed.createComponent(SymbolsPage);
    el = fixture.nativeElement;
    fixture.detectChanges();
    await settle();
  });
  afterEach(async () => {
    TestBed.resetTestingModule();
    await db.delete();
  });

  it('lists the library sorted by label and filters it', async () => {
    expect(labels()).toEqual(['вода', 'дім', 'яблуко']);
    const filters = [...el.querySelectorAll('.filters button')].map((b) => b.textContent?.trim());
    expect(filters).toEqual(['Усі (3)', 'Улюблені (1)', 'Фото (1)']);
    await click('.filters button', 1);
    expect(labels()).toEqual(['яблуко']);
    await click('.filters button', 2);
    expect(labels()).toEqual(['дім']);
  });

  it('toggles the favourite star', async () => {
    await click('[aria-label="Додати в улюблені: вода"]');
    expect((await db.symbols.get('arasaac:2'))?.favourite).toBe(true);
    expect(el.querySelector('.filters button:nth-child(2)')?.textContent?.trim()).toBe(
      'Улюблені (2)',
    );
  });

  it('renames a symbol and refuses an empty label', async () => {
    await click('[aria-label="Змінити підпис: вода"]');
    const input = el.querySelector<HTMLInputElement>('.rename input')!;
    input.value = '  ';
    input.dispatchEvent(new Event('input'));
    el.querySelector<HTMLFormElement>('.rename')!.dispatchEvent(new Event('submit'));
    await settle();
    expect(el.querySelector('[role=alert]')?.textContent).toContain('Введіть підпис.');
    expect((await db.symbols.get('arasaac:2'))?.labelUk).toBe('вода');

    input.value = 'питна вода';
    input.dispatchEvent(new Event('input'));
    el.querySelector<HTMLFormElement>('.rename')!.dispatchEvent(new Event('submit'));
    await settle();
    expect((await db.symbols.get('arasaac:2'))?.labelUk).toBe('питна вода');
    expect(el.querySelector('.rename')).toBeNull();
  });

  it('deletes only after confirmation', async () => {
    await click('[aria-label="Видалити: дім"]');
    expect(el.querySelector('dialog')?.hasAttribute('open')).toBe(true);
    expect(el.querySelector('dialog h2')?.textContent).toContain('Видалити «дім»?');
    await click('dialog .btn:not(.solid)');
    expect(await db.symbols.count()).toBe(3);

    await click('[aria-label="Видалити: дім"]');
    await click('dialog .btn.solid');
    expect(await db.symbols.get('photo:1')).toBeUndefined();
    expect(labels()).toEqual(['вода', 'яблуко']);
    expect(el.querySelector('dialog')?.hasAttribute('open')).toBe(false);
  });
});
