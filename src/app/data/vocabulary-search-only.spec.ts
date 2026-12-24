import { searchVocabularyForCards } from '../features/card-sets/card-sets.data';
import { SEARCH_ONLY_ALIASES, shownAliases } from './vocabulary-search-only';
import { VOCABULARY_PINS } from './vocabulary-pins';
import { VOCABULARY_UK } from './vocabulary-uk';

describe('search-only aliases', () => {
  it('are all aliases in the dictionary, so a typo or a removed word is noticed', () => {
    const aliases = new Set(VOCABULARY_UK.flatMap((entry) => entry.aliases ?? []));
    expect([...SEARCH_ONLY_ALIASES].filter((alias) => !aliases.has(alias))).toEqual([]);
  });

  it('are never the label of a word', () => {
    expect(VOCABULARY_PINS.filter(({ uk }) => SEARCH_ONLY_ALIASES.has(uk))).toEqual([]);
  });

  it('are not shown, and the other aliases are', () => {
    const boat = VOCABULARY_UK.find(({ uk }) => uk === 'човен')!;
    expect(boat.aliases).toContain('лодка');
    expect(shownAliases(boat)).toEqual(['човник']);
    expect(shownAliases({})).toEqual([]);
  });

  it('still find their word', () => {
    const lost = VOCABULARY_UK.flatMap((entry) =>
      (entry.aliases ?? [])
        .filter((alias) => SEARCH_ONLY_ALIASES.has(alias))
        .filter((alias) => !searchVocabularyForCards(alias, VOCABULARY_UK).includes(entry)),
    );
    expect(lost).toEqual([]);
  });
});
