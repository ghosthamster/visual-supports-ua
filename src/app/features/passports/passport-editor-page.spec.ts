import { By } from '@angular/platform-browser';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '../../app.routes';
import type { AppDb } from '../../core/db';
import { ARASAAC_ATTRIBUTION, type SymbolRecord } from '../../core/models';
import { MAX_PASSPORT_ITEMS_PER_SECTION } from '../../core/passport';
import { PassportRepository } from '../../core/services/passport-repository';
import { setupTestDb } from '../../core/services/test-db';
import { SymbolPicker } from '../symbols/symbol-picker';
import { PassportEditorPage } from './passport-editor-page';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function symbol(id: string, labelUk: string): SymbolRecord {
  return {
    id,
    source: id.startsWith('photo') ? 'photo' : 'arasaac',
    sourceId: id.replace('arasaac:', ''),
    labelUk,
    keywords: [labelUk],
    imageUrl: `https://static.arasaac.org/pictograms/${id}.png`,
    attribution: ARASAAC_ATTRIBUTION,
  };
}

describe('PassportEditorPage', () => {
  let db: AppDb;
  let repo: PassportRepository;
  let harness: RouterTestingHarness;
  let root: HTMLElement;
  let page: PassportEditorPage;

  const settle = async () => {
    for (let i = 0; i < 4; i++) {
      await harness.fixture.whenStable();
      harness.detectChanges();
      await sleep(0);
    }
  };
  /** Waits out the 250 ms autosave debounce and the write. */
  const saved = async () => {
    await sleep(320);
    await vi.waitFor(
      () => {
        harness.detectChanges();
        expect(root.querySelector('.save-status')?.textContent).toContain('Збережено');
      },
      { timeout: 10_000 },
    );
  };
  const section = (title: string) =>
    [...root.querySelectorAll<HTMLElement>('section.section-card')].find(
      (el) => el.querySelector('h2')?.textContent?.trim() === title,
    )!;
  const type = (input: HTMLInputElement | HTMLTextAreaElement, value: string) => {
    input.value = value;
    input.dispatchEvent(new Event('input'));
  };
  const open = async (id: string) => {
    page = await harness.navigateByUrl(`/passports/${id}`, PassportEditorPage);
    root = harness.routeNativeElement!;
    await settle();
  };

  beforeEach(async () => {
    db = setupTestDb();
    URL.createObjectURL = vi.fn().mockReturnValue('blob:x');
    URL.revokeObjectURL = vi.fn();
    TestBed.configureTestingModule({ providers: [provideRouter(routes)] });
    repo = TestBed.inject(PassportRepository);
    harness = await RouterTestingHarness.create();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await db.delete();
  });

  it('shows the name, age, photo and the six sections in the agreed order', async () => {
    const created = await repo.create({ name: 'Марійка', age: '7 років' });
    await open(created.id);
    expect(root.querySelector('h1')?.textContent).toBe('Паспорт: Марійка');
    expect(
      [...root.querySelectorAll('section.section-card h2')].map((h) => h.textContent?.trim()),
    ).toEqual([
      'Мене звати…',
      'Я спілкуюся так',
      'Мені подобається',
      'Мені не подобається / мене засмучує',
      'Що мені допомагає заспокоїтися',
      'Як зрозуміти, що мені погано',
      'Важливо знати',
    ]);
    expect(root.querySelector<HTMLInputElement>('input[type="text"]')?.value).toBe('Марійка');
    expect(root.querySelector('#photo-button')?.textContent?.trim()).toBe('Додати фото');
    expect(root.querySelector('.save-status')?.textContent).toContain('Збережено');
    // The page links to the other modes.
    const links = [...root.querySelectorAll<HTMLAnchorElement>('.header-actions a')].map((a) =>
      a.getAttribute('href'),
    );
    // The print link sits before the primary «Переглянути й озвучити» action, which closes the row.
    expect(links).toEqual([`/passports/${created.id}/print`, `/passports/${created.id}/view`]);
  });

  it('autosaves the name and age, and the heading follows the name', async () => {
    const created = await repo.create();
    await open(created.id);
    expect(root.querySelector('h1')?.textContent).toBe('Паспорт дитини');
    const [name, age] = root.querySelectorAll<HTMLInputElement>('.identity-fields input');
    type(name, '  Іван ');
    type(age, '5 років');
    harness.detectChanges();
    expect(root.querySelector('h1')?.textContent).toBe('Паспорт: Іван');
    await saved();
    expect(await repo.get(created.id)).toMatchObject({ name: 'Іван', age: '5 років' });
  });

  it('saves at once when the page is hidden', async () => {
    const created = await repo.create();
    await open(created.id);
    const save = vi.spyOn(repo, 'save');
    type(root.querySelector<HTMLInputElement>('.identity-fields input')!, 'Іван');
    expect(save).not.toHaveBeenCalled();
    window.dispatchEvent(new Event('pagehide'));
    expect(save).toHaveBeenCalledOnce();
    expect(save.mock.calls[0][0].name).toBe('Іван');
  });

  it('drains in-flight edits before leaving without a later redundant write', async () => {
    const created = await repo.create();
    await open(created.id);
    const name = root.querySelector<HTMLInputElement>('.identity-fields input')!;
    const save = repo.save.bind(repo);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const writes = vi.spyOn(repo, 'save').mockImplementationOnce(async (snapshot) => {
      await gate;
      return save(snapshot);
    });
    type(name, 'А');
    const leaving = page.canLeave();
    expect(writes).toHaveBeenCalledOnce();
    type(name, 'АБ');
    release();
    expect(await leaving).toBe(true);
    await saved();
    expect(writes).toHaveBeenCalledTimes(2);
    expect((await repo.get(created.id))!.name).toBe('АБ');
  });

  it('prevents losing a conflicted draft and never recreates a deleted passport', async () => {
    const created = await repo.create();
    await open(created.id);
    type(root.querySelector<HTMLInputElement>('.identity-fields input')!, 'Зміна');
    await repo.delete(created.id);
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await harness.navigateByUrl('/passports');
    expect(confirm).toHaveBeenCalledOnce();
    expect(TestBed.inject(Router).url).toBe(`/passports/${created.id}`);
    const unload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(true);
    confirm.mockReturnValue(true);
    await harness.navigateByUrl('/passports');
    expect(await repo.get(created.id)).toBeUndefined();
  });

  it('adds an item, types in it, and focuses the new field', async () => {
    const created = await repo.create({ name: 'Марійка' });
    await open(created.id);
    const likes = section('Мені подобається');
    likes.querySelector<HTMLElement>('#add-likes')!.click();
    await settle();
    const field = likes.querySelector<HTMLTextAreaElement>('#item-likes-0')!;
    expect(field).not.toBeNull();
    expect(document.activeElement).toBe(field);
    expect(root.querySelector('.sr-only[role="status"]')?.textContent).toContain(
      'Додано пункт 1 до розділу «Мені подобається».',
    );
    type(field, 'Гойдалка');
    await saved();
    expect((await repo.get(created.id))!.sections.likes).toEqual([
      { text: 'Гойдалка', symbolId: null },
    ]);
    // An item that was added but left empty is not stored.
    likes.querySelector<HTMLElement>('#add-likes')!.click();
    await saved();
    expect((await repo.get(created.id))!.sections.likes).toHaveLength(1);
    expect(likes.querySelectorAll('li.item')).toHaveLength(2);
  });

  it('moves and removes items, keeping focus on the control that was used', async () => {
    const created = await repo.create({
      name: 'Марійка',
      sections: {
        calming: [
          { text: 'Навушники', symbolId: null },
          { text: 'Тиша', symbolId: null },
          { text: 'Вода', symbolId: null },
        ],
      },
    });
    await open(created.id);
    const calming = section('Що мені допомагає заспокоїтися');
    const texts = () =>
      [...calming.querySelectorAll<HTMLTextAreaElement>('textarea')].map((el) => el.value);
    expect(texts()).toEqual(['Навушники', 'Тиша', 'Вода']);
    expect(calming.querySelector<HTMLButtonElement>('#move-up-calming-0')!.disabled).toBe(true);
    expect(calming.querySelector<HTMLButtonElement>('#move-down-calming-2')!.disabled).toBe(true);

    calming.querySelector<HTMLElement>('#move-down-calming-0')!.click();
    await settle();
    expect(texts()).toEqual(['Тиша', 'Навушники', 'Вода']);
    expect(document.activeElement?.id).toBe('move-down-calming-1');

    calming.querySelector<HTMLElement>('#move-up-calming-2')!.click();
    await settle();
    expect(texts()).toEqual(['Тиша', 'Вода', 'Навушники']);
    expect(document.activeElement?.id).toBe('move-up-calming-1');

    calming.querySelector<HTMLElement>('#move-up-calming-1')!.click();
    await settle();
    expect(document.activeElement?.id).toBe('move-down-calming-0');
    calming.querySelector<HTMLElement>('#move-down-calming-0')!.click();
    await settle();
    calming.querySelectorAll<HTMLElement>('.item-tools button')[2].click();
    await settle();
    expect(texts()).toEqual(['Вода', 'Навушники']);
    expect(document.activeElement?.id).toBe('add-calming');
    await saved();
    expect((await repo.get(created.id))!.sections.calming.map((item) => item.text)).toEqual([
      'Вода',
      'Навушники',
    ]);
  });

  it('stops at the item limit of a section', async () => {
    const created = await repo.create({
      sections: {
        likes: Array.from({ length: MAX_PASSPORT_ITEMS_PER_SECTION }, (_, i) => ({
          text: `Пункт ${i + 1}`,
          symbolId: null,
        })),
      },
    });
    await open(created.id);
    const likes = section('Мені подобається');
    expect(likes.querySelector<HTMLButtonElement>('#add-likes')!.disabled).toBe(true);
    expect(likes.textContent).toContain('Це найбільше пунктів у розділі.');
    expect(likes.querySelectorAll('li.item')).toHaveLength(MAX_PASSPORT_ITEMS_PER_SECTION);
  });

  it('sets, shows and removes the photo and an item picture chosen in the picker', async () => {
    await db.symbols.bulkAdd([symbol('photo:kid', 'Марійка'), symbol('arasaac:9', 'гойдалка')]);
    const created = await repo.create({
      name: 'Марійка',
      sections: { likes: [{ text: 'Гойдалка', symbolId: null }] },
    });
    await open(created.id);
    const picker = harness.fixture.debugElement.query(By.directive(SymbolPicker))
      .componentInstance as SymbolPicker;
    const open_ = vi.spyOn(picker, 'open').mockResolvedValue();

    root.querySelector<HTMLElement>('#photo-button')!.click();
    expect(open_).toHaveBeenLastCalledWith('photos');
    picker.picked.emit((await db.symbols.get('photo:kid'))!);
    await saved();
    expect((await repo.get(created.id))!.photoId).toBe('photo:kid');
    expect(root.querySelector('img.photo')?.getAttribute('alt')).toBe('Фото дитини');
    expect(root.querySelector('#photo-button')?.textContent?.trim()).toBe('Змінити фото');

    section('Мені подобається').querySelector<HTMLElement>('#picture-likes-0')!.click();
    expect(open_).toHaveBeenLastCalledWith();
    picker.picked.emit((await db.symbols.get('arasaac:9'))!);
    await saved();
    expect((await repo.get(created.id))!.sections.likes[0].symbolId).toBe('arasaac:9');
    expect(section('Мені подобається').querySelector('.picture-slot img')).not.toBeNull();

    section('Мені подобається')
      .querySelector<HTMLElement>('[aria-label^="Прибрати картинку пункту 1"]')!
      .click();
    root.querySelectorAll<HTMLElement>('.photo-actions button')[1].click();
    await saved();
    const stored = (await repo.get(created.id))!;
    expect(stored.photoId).toBeNull();
    expect(stored.sections.likes).toEqual([{ text: 'Гойдалка', symbolId: null }]);
  });

  it('drops a picture that was deleted from the library and says so', async () => {
    await db.symbols.add(symbol('arasaac:9', 'гойдалка'));
    const created = await repo.create({
      sections: { likes: [{ text: 'Гойдалка', symbolId: 'arasaac:9' }] },
    });
    await open(created.id);
    await db.symbols.delete('arasaac:9');
    type(root.querySelector<HTMLInputElement>('.identity-fields input')!, 'Марійка');
    await saved();
    expect((await repo.get(created.id))!.sections.likes).toEqual([
      { text: 'Гойдалка', symbolId: null },
    ]);
    expect(root.querySelector('.error-banner[role="status"]')?.textContent).toContain(
      'Картинку не знайдено',
    );
    expect(section('Мені подобається').querySelector('.picture-slot img')).toBeNull();
  });

  it('reports a conflict when the passport changed elsewhere, and loads the new version on request', async () => {
    const created = await repo.create({ name: 'Марійка' });
    await open(created.id);
    await repo.save({ ...created, name: 'Змінено в іншій вкладці' });
    type(root.querySelector<HTMLInputElement>('.identity-fields input')!, 'Моя правка');
    await sleep(320);
    await vi.waitFor(
      () => {
        harness.detectChanges();
        expect(root.querySelector('.conflict')?.textContent).toContain('в іншій вкладці');
      },
      { timeout: 10_000 },
    );
    expect(root.querySelector('.save-status')?.textContent).toContain('Не збережено');
    expect((await repo.get(created.id))!.name).toBe('Змінено в іншій вкладці');

    [...root.querySelectorAll<HTMLButtonElement>('.conflict button')]
      .find((button) => button.textContent?.includes('Завантажити нову версію'))!
      .click();
    await settle();
    expect(root.querySelector<HTMLInputElement>('.identity-fields input')?.value).toBe(
      'Змінено в іншій вкладці',
    );
    expect(root.querySelector('.conflict')).toBeNull();
  });

  it('says so when the passport does not exist', async () => {
    await open('missing');
    await vi.waitFor(
      () => {
        harness.detectChanges();
        expect(root.querySelector('[role="alert"]')?.textContent).toContain('Паспорт не знайдено');
      },
      { timeout: 10_000 },
    );
    expect(root.querySelector('section.section-card')).toBeNull();
  });

  it('lets the teacher leave once everything is saved, and not before without confirming', async () => {
    const created = await repo.create({ name: 'Марійка' });
    await open(created.id);
    expect(await page.canLeave()).toBe(true);

    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);
    vi.spyOn(repo, 'save').mockRejectedValue(new Error('write failed'));
    type(root.querySelector<HTMLInputElement>('.identity-fields input')!, 'Нове');
    expect(await page.canLeave()).toBe(false);
    expect(confirmSpy).toHaveBeenCalledOnce();
    harness.detectChanges();
    expect(root.querySelector('.conflict')?.textContent).toContain('Не вдалося зберегти');
    confirmSpy.mockReturnValue(true);
    expect(await page.canLeave()).toBe(true);
  });

  it('duplicates the passport and opens the copy', async () => {
    const created = await repo.create({
      name: 'Марійка',
      sections: { likes: [{ text: 'Музика', symbolId: null }] },
    });
    await open(created.id);
    [...root.querySelectorAll<HTMLButtonElement>('.header-actions button')]
      .find((button) => button.textContent?.trim() === 'Дублювати')!
      .click();
    await vi.waitFor(async () => expect(await db.passports.count()).toBe(2), { timeout: 10_000 });
    await settle();
    const copy = (await repo.list()).find((passport) => passport.id !== created.id)!;
    expect(copy.name).toBe('Марійка (копія)');
    expect(copy.sections.likes).toEqual(created.sections.likes);
    await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe(`/passports/${copy.id}`), {
      timeout: 10_000,
    });
  });
});
