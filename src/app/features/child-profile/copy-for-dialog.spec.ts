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
    expect(text('Соня', 'm', 's')).toContain('У назві лишилося ім’я «Соня»');
  });
});
