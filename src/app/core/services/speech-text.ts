// Pure helpers shared by the voice lookup and scripts/build-vocabulary-pins.mjs. Keep this file free
// of imports: the script evaluates it on its own.

/** The key used by the manifest: NFC, trimmed, single-spaced, lower case, one apostrophe form. */
export function normalizeSpeechText(text: string): string {
  return text
    .normalize('NFC')
    .replace(/[’ʼ‘`´]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .toLocaleLowerCase('uk-UA');
}

// Limit exceptions to specific alias/label pairs so they cannot voice an unrelated entry.
const ALIAS_ALLOWLIST = new Map([['іти до школи', 'йти до школи']]);

/** Only spelling variants can borrow a label's audio. Search aliases may mean different things. */
export function aliasSoundsLikeLabel(alias: string, label: string): boolean {
  const key = normalizeSpeechText(alias);
  const target = normalizeSpeechText(label);
  const spelling = (word: string) => word.replace(/[\s\p{Dash_Punctuation}]+/gu, ' ');
  return ALIAS_ALLOWLIST.get(key) === target || spelling(key) === spelling(target);
}
