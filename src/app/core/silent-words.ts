/** At most this many words are named; more, or longer ones, are counted. */
const MAX_NAMED = 3;
const MAX_NAMED_LENGTH = 60;

/** «1 підпис, 2 підписи, 5 підписів» */
type Forms = readonly [one: string, few: string, many: string];

/** Tells the teacher what will not be spoken: «Без звуку: «ґудзик», «Мурчик»». Empty for no words. */
export function silentWordsNote(
  words: readonly string[],
  [one, few, many]: Forms = ['підпис', 'підписи', 'підписів'],
): string {
  if (!words.length) return '';
  const named = words.map((word) => `«${word.trim()}»`).join(', ');
  if (words.length <= MAX_NAMED && named.length <= MAX_NAMED_LENGTH) return `Без звуку: ${named}`;
  const form = new Intl.PluralRules('uk').select(words.length);
  return `Без звуку: ${words.length} ${form === 'one' ? one : form === 'few' ? few : many}`;
}
