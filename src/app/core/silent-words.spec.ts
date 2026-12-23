import { describe, expect, it } from 'vitest';
import { silentWordsNote } from './silent-words';

describe('silentWordsNote', () => {
  it('names a few words and counts many or long ones', () => {
    expect(silentWordsNote([])).toBe('');
    expect(silentWordsNote(['ґудзик', ' Мурчик '])).toBe('Без звуку: «ґудзик», «Мурчик»');
    expect(silentWordsNote(['а', 'б', 'в', 'г'])).toBe('Без звуку: 4 підписи');
    expect(silentWordsNote(['а', 'б', 'в', 'г', 'ґ'])).toBe('Без звуку: 5 підписів');
    expect(silentWordsNote(['дуже довгий підпис '.repeat(5)])).toBe('Без звуку: 1 підпис');
    expect(silentWordsNote(['а', 'б', 'в', 'г'], ['пункт', 'пункти', 'пунктів'])).toBe(
      'Без звуку: 4 пункти',
    );
  });
});
