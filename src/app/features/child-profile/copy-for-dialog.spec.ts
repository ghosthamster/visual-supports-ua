import type { ChildProfile } from '../../core/models';
import { copyMadeText } from './copy-for-dialog';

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
    copyMadeText('дошки', { title, childProfileId }, profiles, copyFor);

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

  it('does not take another word for the name', () => {
    expect(text('Сон', 'm', 's')).not.toContain('У назві');
    const short = [profile('m', 'О'), profile('s', 'Марк Петренко')];
    const said = (title: string, childProfileId: string) =>
      copyMadeText('дошки', { title, childProfileId }, short, null);
    expect(said('Обід', 'm')).not.toContain('У назві');
    expect(said('Маркери', 's')).not.toContain('У назві');
    expect(said('Розклад Марка', 's')).toContain('«Марк Петренко»');
  });
});
