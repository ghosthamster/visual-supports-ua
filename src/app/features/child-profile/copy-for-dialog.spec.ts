import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { ChildProfile } from '../../core/models';
import { type CopiesFor, copyMadeText, CopyForDialog } from './copy-for-dialog';

const profile = (id: string, displayName: string): ChildProfile => ({
  id,
  displayName,
  favouriteRewardSymbolIds: [],
  preferredSymbolSize: 'M',
  boardColor: '#ffffff',
});

describe('copyMadeText', () => {
  const profiles = [profile('m', 'Максим'), profile('s', 'Соня')];
  const text = (title: string, copyFor?: string | null, childProfileId = 'm') =>
    copyMadeText(
      'дошки',
      { title, childProfileId },
      profiles,
      copyFor === undefined ? undefined : [copyFor],
    );

  it('says whose copy it is only when the child changes', () => {
    expect(text('Ранок')).toBe('Копію дошки «Ранок» створено.');
    expect(text('Ранок', 'm')).toBe('Копію дошки «Ранок» створено.');
    expect(text('Ранок', 's')).toBe('Копію дошки «Ранок» створено для профілю «Соня».');
    expect(text('Ранок', null)).toBe('Копію дошки «Ранок» створено без профілю.');
  });

  it('points at the first child’s name left in the title, in any case form', () => {
    expect(text('Ранок Максима', 's')).toContain('У назві лишилося ім’я «Максим»');
    for (const title of ['Соня', 'Ранок Соні', 'Сонин ранок', 'Іграшки для Соні']) {
      expect(text(title, 'm', 's'), title).toContain('У назві лишилося ім’я «Соня»');
    }
  });

  it('counts the copies for several children and names them, but not a whole class', () => {
    const letters = [...'АБВГДЕЖЗИКЛМНОПРСТУФХЦЧШ'];
    const many = letters.map((name, i) => profile(`p${i}`, name));
    const made = (count: number, title = 'Ранок') =>
      copyMadeText(
        'дошки',
        { title, childProfileId: 'm' },
        [...profiles, ...many],
        many.slice(0, count).map(({ id }) => id),
      );
    expect(made(3)).toBe('Створено 3 копії дошки «Ранок»: для профілів «А», «Б», «В».');
    expect(made(5)).toMatch(/^Створено 5 копій .* «А», «Б», «В», «Г», «Д»\.$/);
    expect(made(21)).toBe(
      'Створено 21 копію дошки «Ранок»: для профілів «А», «Б», «В», «Г» та ще 17.',
    );
    expect(made(2, 'Ранок Максима')).toMatch(/У назві лишилося ім’я «Максим».* копії\.$/);
  });

  it('does not take another word for the name', () => {
    expect(text('Сон', 'm', 's')).not.toContain('У назві');
    const short = [profile('m', 'О'), profile('s', 'Марк Петренко')];
    const said = (title: string, childProfileId: string) =>
      copyMadeText('дошки', { title, childProfileId }, short, [null]);
    expect(said('Обід', 'm')).not.toContain('У назві');
    expect(said('Маркери', 's')).not.toContain('У назві');
    expect(said('Розклад Марка', 's')).toContain('«Марк Петренко»');
  });
});

describe('CopyForDialog', () => {
  let fixture: ComponentFixture<CopyForDialog>;
  let root: HTMLElement;
  let picked: CopiesFor[];

  const buttons = () => [...root.querySelectorAll('button')].map((b) => b.textContent!.trim());
  const press = async (name: string) => {
    [...root.querySelectorAll('button')].find((b) => b.textContent!.trim() === name)!.click();
    await fixture.whenStable();
  };
  const boxes = () => [...root.querySelectorAll<HTMLInputElement>('input[type=checkbox]')];
  const open = async (names: string[], current?: string) => {
    fixture = TestBed.createComponent(CopyForDialog);
    root = fixture.nativeElement;
    picked = [];
    fixture.componentInstance.picked.subscribe((ids) => picked.push(ids));
    fixture.componentRef.setInput(
      'profiles',
      names.map((name) => profile(name, name)),
    );
    fixture.componentRef.setInput('current', current);
    await fixture.whenStable();
    fixture.componentInstance.open();
  };

  it('offers several children only where there are two others', async () => {
    await open(['Лев', 'Соня'], 'Лев');
    expect(buttons()).toEqual(['Соня', 'Лев (ще одна копія)', 'Без профілю', 'Скасувати']);
    await press('Соня');
    expect(picked).toEqual([['Соня']]);
  });

  it('makes one copy for each ticked child, and starts anew the next time', async () => {
    await open(['Лев', 'Соня', 'Тимко', 'Ада'], 'Лев');
    await press('Кільком дітям одразу');
    // The child of the original is not in the list.
    expect(boxes().map((box) => box.parentElement!.textContent!.trim())).toEqual([
      'Соня',
      'Тимко',
      'Ада',
    ]);
    const make = () => root.querySelector<HTMLButtonElement>('.primary')!;
    expect(make().disabled).toBe(true);
    boxes()[2].click();
    boxes()[0].click();
    await fixture.whenStable();
    expect(make().textContent!.trim()).toBe('Створити 2 копії');
    await press('Позначити всіх');
    expect(make().textContent!.trim()).toBe('Створити 3 копії');
    expect(buttons()).toContain('Зняти всі позначки');
    boxes()[1].click();
    await fixture.whenStable();
    make().click();
    expect(picked).toEqual([['Соня', 'Ада']]);

    root.querySelector('dialog')!.dispatchEvent(new Event('close'));
    await fixture.whenStable();
    expect(boxes()).toHaveLength(0);
    expect(buttons()).toContain('Кільком дітям одразу');
  });
});
