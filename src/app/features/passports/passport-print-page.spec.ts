import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '../../app.routes';
import type { AppDb } from '../../core/db';
import { ARASAAC_ATTRIBUTION } from '../../core/models';
import { PASSPORT_SECTIONS } from '../../core/passport';
import { PassportRepository } from '../../core/services/passport-repository';
import { setupTestDb } from '../../core/services/test-db';
import { PassportPrintPage } from './passport-print-page';

describe('PassportPrintPage', () => {
  let db: AppDb;
  let repo: PassportRepository;
  let harness: RouterTestingHarness;
  let root: HTMLElement;
  let page: PassportPrintPage;

  const open = async (id: string) => {
    page = await harness.navigateByUrl(`/passports/${id}/print`, PassportPrintPage);
    root = harness.routeNativeElement!;
    await vi.waitFor(
      () => {
        harness.detectChanges();
        expect(root.querySelector('.print-sheet')).not.toBeNull();
      },
      { timeout: 10_000 },
    );
  };
  const bands = () => [...root.querySelectorAll('.p-band')].map((el) => el.textContent?.trim());

  beforeEach(async () => {
    db = setupTestDb();
    URL.createObjectURL = vi.fn().mockReturnValue('blob:x');
    URL.revokeObjectURL = vi.fn();
    await db.symbols.bulkAdd([
      {
        id: 'photo:kid',
        source: 'photo',
        sourceId: '',
        labelUk: 'Марійка',
        keywords: [],
        imageUrl: 'https://static.arasaac.org/pictograms/1.png',
        attribution: '',
      },
      {
        id: 'arasaac:9',
        source: 'arasaac',
        sourceId: '9',
        labelUk: 'гойдалка',
        keywords: [],
        imageUrl: 'https://static.arasaac.org/pictograms/9.png',
        attribution: ARASAAC_ATTRIBUTION,
      },
    ]);
    TestBed.configureTestingModule({ providers: [provideRouter(routes)] });
    repo = TestBed.inject(PassportRepository);
    harness = await RouterTestingHarness.create();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await db.delete();
  });

  it('prints one A4 sheet with the name, photo, a coloured band per filled section and the attribution', async () => {
    const created = await repo.create({
      name: 'Марійка',
      age: '7 років',
      photoId: 'photo:kid',
      sections: {
        communication: [{ text: 'Показую на картки', symbolId: null }],
        likes: [
          { text: 'Музика', symbolId: null },
          { text: '', symbolId: 'arasaac:9' },
        ],
        important: [{ text: 'Алергія на арахіс', symbolId: null }],
      },
    });
    await open(created.id);

    expect(root.querySelectorAll('.print-sheet')).toHaveLength(1);
    expect(root.querySelector('.sheet-count')?.textContent).toContain('на одному аркуші A4');
    expect(root.querySelector('h1')?.textContent).toBe('Друк паспорта «Марійка»');
    expect(root.querySelector('.p-title')?.textContent).toBe('Про мене');
    expect(bands()).toEqual([
      'Мене звати…',
      'Я спілкуюся так',
      'Мені подобається',
      'Важливо знати',
    ]);
    expect(root.querySelector('.p-name')?.textContent).toBe('Марійка');
    expect(root.querySelector('.p-age')?.textContent).toBe('7 років');
    expect(root.querySelector('img.p-photo')?.getAttribute('alt')).toBe('Фото дитини');

    // Each band has the colour of its section and readable text on it.
    const colours = [...root.querySelectorAll<HTMLElement>('.p-section .p-band')].map(
      (el) => el.style.background,
    );
    expect(colours).toHaveLength(3);
    expect(new Set(colours).size).toBe(3);
    expect(
      [...root.querySelectorAll<HTMLElement>('.p-section .p-band')].every((el) => !!el.style.color),
    ).toBe(true);

    // Items show their text, a picture-only item shows its label, and every picture is large.
    expect(
      [...root.querySelectorAll('.p-item .p-text')].map((el) => el.textContent?.trim()),
    ).toEqual(['Показую на картки', 'Музика', 'гойдалка', 'Алергія на арахіс']);
    expect(root.querySelectorAll('.p-item img.p-picture')).toHaveLength(1);
    // «Важливо знати» runs the full width.
    expect(root.querySelectorAll('.p-items.is-wide')).toHaveLength(1);
    expect(root.querySelector('.print-attribution')?.textContent).toContain('ARASAAC');
  });

  it('leaves out empty sections and still prints an empty passport', async () => {
    const created = await repo.create();
    await open(created.id);
    expect(bands()).toEqual(['Мене звати…']);
    expect(root.querySelector('.p-name')?.textContent?.trim()).toBe('');
    expect(root.querySelector('h1')?.textContent).toBe('Друк паспорта «Без імені»');
  });

  it('continues onto a second A4 sheet with a running heading when the content does not fit', async () => {
    const long = (text: string) =>
      Array.from({ length: 12 }, (_, i) => ({ text: `${text} ${i + 1}`, symbolId: 'arasaac:9' }));
    const created = await repo.create({
      name: 'Марійка',
      sections: {
        communication: long('Спілкування'),
        likes: long('Подобається'),
        dislikes: long('Засмучує'),
        calming: long('Заспокоює'),
      },
    });
    await open(created.id);
    const sheets = root.querySelectorAll('.print-sheet');
    expect(sheets.length).toBeGreaterThanOrEqual(2);
    expect(root.querySelector('.sheet-count')?.textContent).toContain(
      `займає ${sheets.length} аркуші A4`,
    );
    expect(sheets[0].querySelector('.p-title')).not.toBeNull();
    expect(sheets[1].querySelector('.p-title')).toBeNull();
    expect(sheets[1].querySelector('.p-running')?.textContent).toContain('Про мене: Марійка');
    expect(sheets[1].querySelector('.p-running')?.textContent).toContain(
      `аркуш 2 з ${sheets.length}`,
    );
    // All 48 items are printed exactly once, headings are not orphaned.
    expect(root.querySelectorAll('.p-item')).toHaveLength(48);
    expect(root.textContent).toContain('(продовження)');
    expect(
      [...root.querySelectorAll('.p-section')].every(
        (el) => el.querySelectorAll('.p-item').length > 0,
      ),
    ).toBe(true);
    // The section headings are the agreed ones, in order.
    const titles = new Set(PASSPORT_SECTIONS.map((section) => section.title));
    const seen = [...root.querySelectorAll('.p-section .p-band')].map((el) =>
      el.textContent!.trim().replace(' (продовження)', ''),
    );
    expect(seen.every((title) => titles.has(title))).toBe(true);
  });

  it('waits for both the photo and pictogram to decode before opening print', async () => {
    const created = await repo.create({
      photoId: 'photo:kid',
      sections: { likes: [{ text: '', symbolId: 'arasaac:9' }] },
    });
    await open(created.id);
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    const button = root.querySelector<HTMLButtonElement>('.print-tools button')!;
    let photoReady!: () => void;
    let pictureReady!: () => void;
    root.querySelector<HTMLImageElement>('.p-photo')!.decode = () =>
      new Promise<void>((resolve) => (photoReady = resolve));
    root.querySelector<HTMLImageElement>('.p-picture')!.decode = () =>
      new Promise<void>((resolve) => (pictureReady = resolve));
    button.click();
    photoReady();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(print).not.toHaveBeenCalled();
    pictureReady();
    await vi.waitFor(() => expect(print).toHaveBeenCalledOnce());
  });

  it('does not silently print missing images or a different passport after navigation', async () => {
    const created = await repo.create({ photoId: 'photo:kid' });
    const other = await repo.create();
    await open(created.id);
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const image = root.querySelector<HTMLImageElement>('.p-photo')!;
    const button = root.querySelector<HTMLButtonElement>('.print-tools button')!;
    image.decode = vi.fn().mockRejectedValue(new Error('offline'));
    button.click();
    await vi.waitFor(() => expect(confirm).toHaveBeenCalledOnce());
    expect(print).not.toHaveBeenCalled();

    let ready!: () => void;
    image.decode = () => new Promise<void>((resolve) => (ready = resolve));
    harness.detectChanges();
    button.click();
    await open(other.id);
    ready();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(print).not.toHaveBeenCalled();
  });

  it('warns, without losing text, when a sheet overflows', async () => {
    const created = await repo.create({ name: 'Марійка' });
    await open(created.id);
    const sheet = root.querySelector<HTMLElement>('.passport-page')!;
    Object.defineProperty(sheet, 'clientHeight', { configurable: true, value: 100 });
    Object.defineProperty(sheet, 'scrollHeight', { configurable: true, value: 140 });
    (page as unknown as { checkOverflow(): void }).checkOverflow();
    harness.detectChanges();
    expect(root.querySelector<HTMLButtonElement>('.print-tools button')!.disabled).toBe(true);
    expect(root.querySelector('.overflow-warning')?.textContent).toContain(
      'Текст на аркуші 1 не вміщується повністю.',
    );
  });

  it('links back to the editor and explains a missing passport', async () => {
    const created = await repo.create({ name: 'Марійка' });
    await open(created.id);
    expect(root.querySelector('.print-tools a')?.getAttribute('href')).toBe(
      `/passports/${created.id}`,
    );
    await harness.navigateByUrl('/passports/missing/print', PassportPrintPage);
    await vi.waitFor(
      () => {
        harness.detectChanges();
        expect(harness.routeNativeElement!.querySelector('[role="alert"]')?.textContent).toContain(
          'Паспорт не знайдено',
        );
      },
      { timeout: 10_000 },
    );
  });
});
