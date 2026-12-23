export const apostrophe = /['’ʼ`‘´]/gu;

const wordPattern = /[\p{L}\p{N}]+(?:'[\p{L}\p{N}]+)*/gu;

/** How text is compared in search: letter case, spaces and apostrophe variants do not matter. */
export function dictionaryKey(text: string): string {
  return text.normalize('NFC').trim().replace(/\s+/gu, ' ').toLowerCase().replace(apostrophe, "'");
}

export function words(text: string): string[] {
  return dictionaryKey(text).match(wordPattern) ?? [];
}

const cyrillic = /^[\p{Script=Cyrillic}']+$/u;

/** The same word, allowing a prefix, an English plural or a Ukrainian ending ("книга"/"книги"). */
export function sameWord(keyword: string, term: string): boolean {
  if (keyword === term) return true;
  // "I" in "I'm", but not the single Ukrainian letter "м" in "м'яч".
  if (/^[a-z]{1,2}$/u.test(term) && keyword.startsWith(term + "'")) return true;
  if (term.length >= 3 && keyword.startsWith(term)) return true;
  if (keyword.length >= 3 && term.startsWith(keyword)) return true;
  if (keyword.length < 3 || term.length < 3) return false;
  if (term.endsWith('y') && keyword === term.slice(0, -1) + 'ies') return true;
  if (keyword.endsWith('y') && term === keyword.slice(0, -1) + 'ies') return true;
  if (keyword.length < 4 || term.length < 4 || !cyrillic.test(keyword + term)) return false;
  let common = 0;
  while (common < keyword.length && keyword[common] === term[common]) common++;
  // Bound both endings: "книжка"/"книжками" share a stem, "пити"/"питання" do not.
  return (
    common >= 3 &&
    Math.min(keyword.length, term.length) - common <= 2 &&
    Math.max(keyword.length, term.length) - common <= 3
  );
}
