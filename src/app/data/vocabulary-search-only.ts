import type { VocabularyEntry } from './vocabulary-uk';

/**
 * Dictionary aliases that only help the search: teachers type them, but they are not good Ukrainian,
 * or they name what the picture shows and not the word itself. So no page may show them as a synonym.
 * Regional and colloquial words that dictionaries record stay out of this list and are shown.
 *
 * The file holds words only and imports no dictionary, so a lazy page can use it. Every line must
 * be an alias in the dictionary (`vocabulary-search-only.spec.ts`).
 */
export const SEARCH_ONLY_ALIASES: ReadonlySet<string> = new Set([
  // Russianisms
  'брюки',
  'вилка',
  'виключи',
  'виключити',
  'включи',
  'включити',
  'дядя',
  'занавіска',
  'клюшки для гольфу',
  'лодка',
  'миючий засіб',
  'молодожони',
  'носки',
  'носок',
  'повар',
  'сморкатися',
  'совушка',
  'сушилка для білизни',
  'тапки',
  'тапочки',
  'творог',
  'тьотя',
  'хлопати',
  'циплятко',
  'шарик',
  // Misspellings and spellings from before the 2019 orthography
  'арт-терапія',
  'блок флейта',
  'гудзик',
  'дзига',
  'жук сонечко',
  'какао порошок',
  'компакт диск',
  'конфетті',
  'крісло гойдалка',
  'кубик-рубика',
  'міні-гольф',
  'не рідко',
  'орігамі',
  'поза вчора',
  'проектор',
  'проектори',
  'пятниця',
  'ресепшионіст',
  'робот пилосос',
  'рок музика',
  'після завтра',
  'смарт-годинник',
  'собака помічник',
  'цибуля порей',
  // Wrong case forms
  'базиліка',
  'інжира',
  'каруселю',
  'шашлика',
  // What the picture shows too, but no synonym
  'відкрити рот',
  'відкривати рот',
  'відкрий рот',
  'лікувати зуби',
  'лікування зубів',
]);

/** The aliases of a word that a page may show. */
export function shownAliases(entry: Pick<VocabularyEntry, 'aliases'>): string[] {
  return (entry.aliases ?? []).filter((alias) => !SEARCH_ONLY_ALIASES.has(alias));
}
