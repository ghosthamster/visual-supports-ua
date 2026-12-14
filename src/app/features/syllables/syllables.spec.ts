import { describe, expect, it } from 'vitest';
import { splitText, syllables } from './syllables';

const split = (word: string) => syllables(word).join('-');

describe('Ukrainian syllables', () => {
  it('leaves one-vowel words and words without vowels whole', () => {
    expect(split('кіт')).toBe('кіт');
    expect(split('п’ять')).toBe('п’ять');
    expect(split('в')).toBe('в');
    expect(split('Київ')).toBe('Ки-їв');
  });

  it('gives a single consonant to the next syllable', () => {
    expect(split('мама')).toBe('ма-ма');
    expect(split('корова')).toBe('ко-ро-ва');
    expect(split('молоко')).toBe('мо-ло-ко');
    expect(split('моя')).toBe('мо-я');
    expect(split('країна')).toBe('кра-ї-на');
  });

  it('splits doubled consonants in half', () => {
    expect(split('Ганна')).toBe('Ган-на');
    expect(split('життя')).toBe('жит-тя');
    expect(split('знання')).toBe('знан-ня');
    expect(split('сіллю')).toBe('сіл-лю');
  });

  it('keeps й and a sonorant before a noisy consonant behind', () => {
    expect(split('сонце')).toBe('сон-це');
    expect(split('морква')).toBe('мор-ква');
    expect(split('чайник')).toBe('чай-ник');
    expect(split('дівчинка')).toBe('дів-чин-ка');
    expect(split('лавка')).toBe('лав-ка');
  });

  it('splits two consecutive sonorants between syllables', () => {
    expect(split('вовна')).toBe('вов-на');
    expect(split('вірний')).toBe('вір-ний');
    expect(split('батальйон')).toBe('ба-таль-йон');
  });

  it('moves other clusters to the next syllable', () => {
    expect(split('школа')).toBe('шко-ла');
    expect(split('листя')).toBe('ли-стя');
    expect(split('місто')).toBe('мі-сто');
    expect(split('гострий')).toBe('го-стрий');
    expect(split('люблю')).toBe('лю-блю');
    expect(split('мудрий')).toBe('му-дрий');
    expect(split('Кузьма')).toBe('Ку-зьма');
    expect(split('кішка')).toBe('кі-шка');
    expect(split('підручник')).toBe('пі-дру-чник');
  });

  it('keeps a voiced noisy consonant before a voiceless one behind', () => {
    expect(split('казка')).toBe('каз-ка');
    expect(split('книжка')).toBe('книж-ка');
    expect(split('грудка')).toBe('груд-ка');
    expect(split('везти')).toBe('вез-ти');
    expect(split('піддашшя')).toBe('під-даш-шя');
  });

  it('keeps ь, the apostrophe, дж and дз with their consonant', () => {
    expect(split('сільський')).toBe('сіль-ський');
    expect(split('дітьми')).toBe('ді-тьми');
    expect(split("пам'ять")).toBe("па-м'ять");
    expect(split('сім’я')).toBe('сі-м’я');
    expect(split('ходжу')).toBe('хо-джу');
    expect(split('дзвоник')).toBe('дзво-ник');
  });

  it('keeps capital letters as typed', () => {
    expect(split('МАМА')).toBe('МА-МА');
    expect(split('Оленка')).toBe('О-лен-ка');
  });

  it('keeps spaces, punctuation, numbers and line breaks between words', () => {
    const parts = splitText('Мама мила раму, 2 рази!\n«Будь-ласка».');
    expect(parts.map((p) => (p.kind === 'word' ? p.syllables.join('-') : p.text)).join('')).toBe(
      'Ма-ма ми-ла ра-му, 2 ра-зи!\n«Будь-ла-ска».',
    );
    expect(splitText("'кіт'")).toEqual([
      { kind: 'text', text: "'" },
      { kind: 'word', syllables: ['кіт'] },
      { kind: 'text', text: "'" },
    ]);
  });

  it('preserves stress marks, decomposed letters and modifier-letter apostrophes', () => {
    expect(splitText('ʼМа́маʼ Україна крайня памʼять')).toEqual([
      { kind: 'text', text: 'ʼ' },
      { kind: 'word', syllables: ['Ма́', 'ма'] },
      { kind: 'text', text: 'ʼ ' },
      { kind: 'word', syllables: ['У', 'кра', 'ї', 'на'] },
      { kind: 'text', text: ' ' },
      { kind: 'word', syllables: ['край', 'ня'] },
      { kind: 'text', text: ' ' },
      { kind: 'word', syllables: ['па', 'мʼять'] },
    ]);
  });
});
