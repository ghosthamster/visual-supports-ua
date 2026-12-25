import { NO_ERRORS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { announceDataCleared } from '../../core/data-cleared';
import type { SymbolRecord } from '../../core/models';
import { SettingsService } from '../../core/services/settings.service';
import { SymbolLibraryService } from '../../core/services/symbol-library.service';
import { ActivitiesPage } from './activities-page';
import { loadConfig, picturesOf, STORAGE_KEY } from './activity-config';

const photo = (id: string): SymbolRecord => ({
  id,
  source: 'photo',
  sourceId: id,
  labelUk: 'фото ' + id,
  keywords: [],
  attribution: '',
});

describe('ActivitiesPage and its stored pictures', () => {
  const get = vi.fn<SymbolLibraryService['get']>();

  async function open() {
    const fixture = TestBed.createComponent(ActivitiesPage);
    document.body.append(fixture.nativeElement);
    const el = fixture.nativeElement as HTMLElement;
    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(el.querySelector('.workspace')).not.toBeNull();
    });
    const button = (text: string) =>
      [...el.querySelectorAll('button')].find((item) => item.textContent.trim() === text);
    const press = async (item: HTMLElement | undefined | null) => {
      item!.click();
      await fixture.whenStable();
    };
    return { fixture, el, button, press };
  }
  const store = (config: object) =>
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...loadConfig(null), ...config }));

  beforeEach(() => {
    localStorage.removeItem(STORAGE_KEY);
    get.mockReset();
    TestBed.configureTestingModule({
      providers: [
        { provide: SymbolLibraryService, useValue: { get } },
        { provide: SettingsService, useValue: { load: () => Promise.reject(new Error('none')) } },
      ],
    }).overrideComponent(ActivitiesPage, {
      set: { imports: [FormsModule], schemas: [NO_ERRORS_SCHEMA] },
    });
  });
  afterEach(() => localStorage.removeItem(STORAGE_KEY));

  it('keeps photos that cannot be read now, also when the list is changed', async () => {
    const steps = [{ key: 'photo:2', label: 'крок' }];
    const { sequencing, categories } = loadConfig(null);
    store({
      kind: 'sort',
      sorting: { ...loadConfig(null).sorting, source: 'custom' },
      lists: [
        { kind: 'sort', pictures: ['photo:1', 'word:кіт', 'photo:2'] },
        { kind: 'lotto', pictures: ['photo:2'] },
      ],
      categories: [{ name: 'Наші', image: 'photo:2' }, ...categories.slice(1)],
      sequencing: { ...sequencing, customSteps: steps },
    });
    get.mockImplementation(async (id) => {
      if (id === 'photo:2') throw new Error('unreadable');
      return photo(id);
    });
    const { el, press, fixture } = await open();
    expect(el.querySelector('#list-status')?.textContent).toContain('Не вдалося прочитати');
    expect(el.querySelectorAll('.thumb')).toHaveLength(2);
    await press(el.querySelector<HTMLElement>('.thumb'));

    const kept = loadConfig(localStorage);
    expect(picturesOf(kept, 'sort')).toEqual(['word:кіт', 'photo:2']);
    expect(picturesOf(kept, 'lotto')).toEqual(['photo:2']);
    expect(kept.categories[0].image).toBe('photo:2');
    expect(kept.sequencing.customSteps).toEqual(steps);
    fixture.destroy();
  });

  it('drops a photo that is no longer in the library', async () => {
    store({ lists: [{ kind: 'pairs', pictures: ['word:кіт', 'photo:1'] }] });
    get.mockResolvedValue(undefined);
    const { el, fixture } = await open();
    expect(el.querySelector('#list-status')?.textContent).toContain('уже немає в бібліотеці');
    expect(picturesOf(loadConfig(localStorage))).toEqual(['word:кіт']);
    fixture.destroy();
  });

  it('does not bring pictures back after all data was deleted in another tab', async () => {
    const { button, press, fixture } = await open();
    await press(button('Очистити'));
    expect(button('Повернути')).toBeDefined();
    announceDataCleared();
    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(button('Повернути')).toBeUndefined();
    });
    fixture.destroy();
  });

  it('«Застосувати» leads back to the pictures of the teacher, also after a second set', async () => {
    const own = ['photo:1', 'word:кіт', 'word:суп'];
    store({ lists: [{ kind: 'pairs', pictures: own }] });
    get.mockImplementation(async (id) => photo(id));
    const { el, button, press, fixture } = await open();
    const apply = async (id: string) => {
      el.querySelector<HTMLSelectElement>('.preset select')!.value = id;
      await press(button('Застосувати'));
    };
    await apply('food');
    expect(picturesOf(loadConfig(localStorage))).not.toEqual(own);
    await apply('starter');

    // Another tab has changed another worksheet meanwhile.
    const stored = loadConfig(localStorage);
    store({ ...stored, lists: [...stored.lists, { kind: 'lotto', pictures: ['word:банан'] }] });
    await press(button('Повернути'));
    expect(picturesOf(loadConfig(localStorage), 'pairs')).toEqual(own);
    expect(picturesOf(loadConfig(localStorage), 'lotto')).toEqual(['word:банан']);
    expect(el.querySelector('#list-status')?.textContent).toBe('Малюнки повернуто.');
    expect(button('Повернути')).toBeUndefined();

    // A changed list is the teacher's new start: nothing leads back over it.
    await apply('food');
    await press(el.querySelector<HTMLElement>('.thumb'));
    expect(button('Повернути')).toBeUndefined();
    fixture.destroy();
  });

  it('a set applied after «Очистити» still leads back to the pictures from before', async () => {
    const own = ['word:кіт', 'word:суп'];
    store({ lists: [{ kind: 'pairs', pictures: own }] });
    const { el, button, press, fixture } = await open();
    await press(button('Очистити'));
    el.querySelector<HTMLSelectElement>('.preset select')!.value = 'food';
    await press(button('Застосувати'));
    await press(button('Повернути'));
    expect(picturesOf(loadConfig(localStorage))).toEqual(own);
    fixture.destroy();
  });

  it('«Редагувати як власну» leads back to the steps it replaced', async () => {
    const customSteps = [
      { key: 'word:кіт', label: 'мій крок' },
      { key: 'word:суп', label: 'ще крок' },
    ];
    const { sequencing } = loadConfig(null);
    store({ kind: 'sequence', sequencing: { ...sequencing, customSteps } });
    const { button, press, fixture } = await open();
    await press(button('Редагувати як власну'));
    expect(loadConfig(localStorage).sequencing.customSteps).not.toEqual(customSteps);
    expect(document.activeElement).toBe(button('Повернути'));
    await press(button('Повернути'));
    const { sequencing: back, options } = loadConfig(localStorage);
    expect(back).toMatchObject({ source: 'custom', customSteps });
    // Not the title of the ready sequence.
    expect(options.sequence.title).toBe('Послідовність');
    fixture.destroy();
  });

  it('offers no way back where nothing was lost', async () => {
    store({ kind: 'sequence' });
    const { el, button, press, fixture } = await open();
    await press(button('Редагувати як власну'));
    expect(button('Повернути')).toBeUndefined();
    expect(document.activeElement?.textContent).toContain('Кроки послідовності');
    expect(el.querySelector('#list-status')?.textContent).toBe(
      'Кроки скопійовано у власну послідовність.',
    );
    fixture.destroy();
  });
});
