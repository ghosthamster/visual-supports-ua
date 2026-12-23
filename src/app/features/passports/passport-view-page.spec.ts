import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '../../app.routes';
import type { AppDb } from '../../core/db';
import { ARASAAC_ATTRIBUTION } from '../../core/models';
import { PassportRepository } from '../../core/services/passport-repository';
import { setupTestDb } from '../../core/services/test-db';
import { UkSpeechService } from '../../core/services/uk-speech.service';
import { PassportViewPage } from './passport-view-page';

describe('PassportViewPage', () => {
  let db: AppDb;
  let repo: PassportRepository;
  let harness: RouterTestingHarness;
  let root: HTMLElement;
  let speak: ReturnType<typeof vi.spyOn>;

  const open = async (id: string) => {
    await harness.navigateByUrl(`/passports/${id}/view`, PassportViewPage);
    root = harness.routeNativeElement!;
    await vi.waitFor(
      () => {
        harness.detectChanges();
        expect(root.querySelector('[role="status"]:not(.notice)')?.textContent ?? '').not.toContain(
          'Відкриваємо',
        );
      },
      { timeout: 10_000 },
    );
  };

  beforeEach(async () => {
    db = setupTestDb();
    URL.createObjectURL = vi.fn().mockReturnValue('blob:x');
    URL.revokeObjectURL = vi.fn();
    speak = vi.spyOn(UkSpeechService.prototype, 'speak').mockImplementation(() => undefined);
    TestBed.configureTestingModule({ providers: [provideRouter(routes)] });
    repo = TestBed.inject(PassportRepository);
    harness = await RouterTestingHarness.create();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await db.delete();
  });

  it('shows the passport with a read-aloud button on every item, and only the sections that have items', async () => {
    await db.symbols.add({
      id: 'arasaac:9',
      source: 'arasaac',
      sourceId: '9',
      labelUk: 'гойдалка',
      keywords: [],
      imageUrl: 'https://static.arasaac.org/pictograms/9.png',
      attribution: ARASAAC_ATTRIBUTION,
    });
    const created = await repo.create({
      name: 'Марійка',
      age: '7 років',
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

    expect(root.querySelector('h1')?.textContent).toBe('Про мене');
    expect([...root.querySelectorAll('section.card h2')].map((h) => h.textContent?.trim())).toEqual(
      ['Мене звати…', 'Я спілкуюся так', 'Мені подобається', 'Важливо знати'],
    );
    expect(root.querySelector('.name')?.textContent).toBe('Марійка');
    expect(root.querySelector('.age')?.textContent).toBe('7 років');
    const items = [...root.querySelectorAll('li.item')];
    expect(items.map((item) => item.querySelector('.text')?.textContent?.trim())).toEqual([
      'Показую на картки',
      'Музика',
      'гойдалка',
      'Алергія на арахіс',
    ]);
    // Each item has its own button with a name that says what it reads.
    expect(
      items.map((item) => item.querySelector('button.speak')?.getAttribute('aria-label')),
    ).toEqual([
      'Озвучити: Показую на картки',
      'Озвучити: Музика',
      'Озвучити: гойдалка',
      'Озвучити: Алергія на арахіс',
    ]);
    expect(items[2].querySelector('img.picture')).not.toBeNull();
  });

  it('reads an item aloud with the speech service and marks the one just read', async () => {
    const created = await repo.create({
      name: 'Марійка',
      sections: {
        calming: [
          { text: '  Навушники ', symbolId: null },
          { text: 'Тиха кімната', symbolId: null },
        ],
      },
    });
    await open(created.id);
    const buttons = root.querySelectorAll<HTMLButtonElement>('li.item button.speak');
    buttons[1].click();
    harness.detectChanges();
    expect(speak).toHaveBeenCalledTimes(1);
    expect(speak).toHaveBeenLastCalledWith('Тиха кімната');
    expect(root.querySelectorAll('li.item.is-speaking')).toHaveLength(1);
    buttons[0].click();
    expect(speak).toHaveBeenLastCalledWith('Навушники');
  });

  it('tells which items have no sound here, and nothing when all of them can be read', async () => {
    const created = await repo.create({
      name: 'Марійка',
      sections: { likes: [{ text: 'Гойдалка', symbolId: null }] },
    });
    const silent = vi
      .spyOn(UkSpeechService.prototype, 'silent')
      .mockImplementation((texts) => texts.filter((text) => text !== 'Гойдалка'));
    await open(created.id);
    expect(root.querySelector('.notice')?.textContent).toContain('Без звуку: «ім’я».');
    silent.mockReturnValue([]);
    const other = await repo.create({ name: 'Марійка' });
    await open(other.id);
    expect(root.querySelector('.notice')).toBeNull();
  });

  it('stops speech on both a reused view and a normal route exit', async () => {
    const options = { sections: { likes: [{ text: 'Гойдалка', symbolId: null }] } };
    const first = await repo.create(options);
    const second = await repo.create(options);
    await open(first.id);
    const stop = vi.spyOn(UkSpeechService.prototype, 'stop');
    root.querySelector<HTMLButtonElement>('li.item button.speak')!.click();
    await open(second.id);
    expect(stop).toHaveBeenCalledOnce();
    expect(root.querySelector('.is-speaking')).toBeNull();
    root.querySelector<HTMLButtonElement>('li.item button.speak')!.click();
    await harness.navigateByUrl('/passports');
    expect(stop).toHaveBeenCalledTimes(2);
  });

  it('reads the name and age, and offers no name button for a passport without a name', async () => {
    const named = await repo.create({ name: 'Марійка', age: '7 років' });
    await open(named.id);
    root.querySelector<HTMLButtonElement>('.identity .speak')!.click();
    expect(speak).toHaveBeenLastCalledWith('Мене звати Марійка. 7 років.');
    expect(root.querySelector('.identity .speak .sr-only')?.textContent).toBe('Озвучити ім’я');

    const anonymous = await repo.create();
    await open(anonymous.id);
    expect(root.querySelector('.identity .speak')).toBeNull();
    expect(root.querySelector('.name')?.textContent).toBe('…');
    expect(root.textContent).toContain('У цьому паспорті ще немає пунктів.');
  });

  it('links to the editor and to printing, and explains a missing passport', async () => {
    const created = await repo.create({ name: 'Марійка' });
    await open(created.id);
    const links = [...root.querySelectorAll<HTMLAnchorElement>('.top-actions a')].map((a) =>
      a.getAttribute('href'),
    );
    expect(links).toEqual([`/passports/${created.id}`, `/passports/${created.id}/print`]);

    await harness.navigateByUrl('/passports/missing/view', PassportViewPage);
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
