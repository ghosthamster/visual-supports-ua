import { hasTerm, searchKey, searchTerms } from './text-match';

describe('list search', () => {
  const found = (text: string, query: string) =>
    searchTerms(query).every((term) => hasTerm(searchKey(text), term));

  it('takes the words in any order and needs all of them', () => {
    expect(found('Дошка 2 Соня', 'Соня 2')).toBe(true);
    expect(found('Дошка 2 Соня', 'Соня 3')).toBe(false);
    expect(found('Дошка 2 Соня', '  ')).toBe(true);
  });

  it('ignores letter case, extra spaces and every kind of apostrophe', () => {
    for (const query of ["М'ЯЧ", 'м’яч', 'мʼяч', 'мяч', ' м`яч ']) {
      expect(found('Мій  М’яч', query), query).toBe(true);
    }
  });

  it('takes «е» typed for «є», and the other way round', () => {
    expect(found('Моє ім’я', 'мое імя')).toBe(true);
    expect(found('Мене звати', 'мєне')).toBe(true);
    expect(found('Моє ім’я', 'мої')).toBe(false);
  });

  it('takes a hyphen between letters as a space', () => {
    for (const query of ['будь-ласка', 'будь ласка', 'Будь‑ласка']) {
      expect(found('Скажи будь ласка', query), query).toBe(true);
      expect(found('Скажи «будь-ласка»', query), query).toBe(true);
    }
    expect(found('Літери а-б-в', 'а-б-в')).toBe(true);
    // Half a word typed: the hyphen is the last sign so far.
    expect(found('Скажи будь ласка', 'будь-')).toBe(true);
    expect(found('Говорю по-українськи', 'по-')).toBe(true);
    expect(found('Говорю по-українськи', 'по-укр')).toBe(true);
    expect(found('Ранок Анна-Марія', 'анна марія')).toBe(true);
    // Between numbers it stays: a range is not two numbers.
    expect(searchTerms('5-7')).toEqual(['5-7']);
  });

  it('leaves out the signs around a word, but not a query of signs only', () => {
    for (const query of ['соня, ранок', '«Ранок»', 'ранок – Соня', '№2 ранок', 'ранок!']) {
      expect(found('Ранок 2 Соня', query), query).toBe(true);
    }
    expect(found('Ранок 10:30', '10:30')).toBe(true);
    expect(found('Ранок', '!!!')).toBe(false);
    expect(found('Ранок 🌞', '🌞')).toBe(true);
  });

  it('finds a part of a word, but only a whole number', () => {
    expect(found('Після обіду', 'обід')).toBe(true);
    expect(found('Дошка 12', '2')).toBe(false);
    expect(found('Група 7Б', '7')).toBe(true);
  });
});
