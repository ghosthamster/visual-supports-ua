/**
 * Splits Ukrainian text into syllables for early readers («читання по складах»).
 *
 * Every vowel makes one syllable. Consonants between two vowels follow the school phonetic rules:
 * - one consonant goes to the next syllable: ма-ма, ко-ро-ва;
 * - a doubled consonant splits in half: Ган-на, жит-тя, знан-ня;
 * - a sonorant (в, й, л, м, н, р) before another consonant stays behind: сон-це, мор-ква,
 *   чай-ник, дів-чин-ка, вір-ний;
 * - any other cluster goes to the next syllable: ли-стя, ка-зка, ді-тьми.
 * «ь» and the apostrophe stay with the consonant before them; «дж» and «дз» count as one sound.
 */

export type TextPart =
  | { readonly kind: 'word'; readonly syllables: readonly string[] }
  | { readonly kind: 'text'; readonly text: string };

const VOWELS = new Set('аеєиіїоуюяыэё');
const SONORANTS = new Set('вйлмнр');
const SOFTENERS = new Set("ь'’ʼ");
// Treat the Unicode modifier letter U+02BC as an apostrophe alongside ' and ’.
const LETTERS = String.raw`(?:(?!ʼ)\p{L}\p{M}*)+`;
const WORD = new RegExp(`${LETTERS}(?:['’ʼ]${LETTERS})*`, 'gu');

/** A run of letters the reader sees as one sound, e.g. «ль», «дж», «м'». */
interface Unit {
  readonly text: string;
  readonly vowel: boolean;
  /** The base consonant in lower case, for comparing doubled letters. */
  readonly base: string;
}

function units(word: string): Unit[] {
  const result: Unit[] = [];
  const letters = word.match(/\P{M}\p{M}*|\p{M}+/gu) ?? [];
  for (let i = 0; i < letters.length; i++) {
    const letter = letters[i];
    const lower = letter.normalize('NFC').toLowerCase().replace(/\p{M}/gu, '');
    const previous = result.at(-1);
    if (SOFTENERS.has(lower) && previous && !previous.vowel) {
      result[result.length - 1] = { ...previous, text: previous.text + letter };
      continue;
    }
    const next = letters[i + 1]?.toLowerCase();
    if (lower === 'д' && (next === 'ж' || next === 'з')) {
      result.push({ text: letter + letters[i + 1], vowel: false, base: lower + next });
      i++;
      continue;
    }
    result.push({ text: letter, vowel: VOWELS.has(lower), base: lower });
  }
  return result;
}

/** How many consonant units of the cluster stay with the syllable before it. */
function keepBehind(cluster: readonly Unit[]): number {
  if (cluster.length < 2) return 0;
  const [first, second] = cluster;
  return first.base === second.base || SONORANTS.has(first.base) ? 1 : 0;
}

/** Splits one word into syllables, preserving marks and apostrophes as typed. */
export function syllables(word: string): string[] {
  const parts = units(word);
  const vowels = parts.flatMap((unit, index) => (unit.vowel ? [index] : []));
  if (vowels.length < 2) return [word];
  const result: string[] = [];
  let start = 0;
  for (let v = 0; v < vowels.length - 1; v++) {
    const cluster = parts.slice(vowels[v] + 1, vowels[v + 1]);
    const end = vowels[v] + 1 + keepBehind(cluster);
    result.push(join(parts, start, end));
    start = end;
  }
  result.push(join(parts, start, parts.length));
  return result;
}

function join(parts: readonly Unit[], start: number, end: number): string {
  return parts
    .slice(start, end)
    .map((unit) => unit.text)
    .join('');
}

/** Splits free text into words (with syllables) and everything between them, kept verbatim. */
export function splitText(text: string): TextPart[] {
  const result: TextPart[] = [];
  let last = 0;
  for (const match of text.matchAll(WORD)) {
    if (match.index > last) result.push({ kind: 'text', text: text.slice(last, match.index) });
    result.push({ kind: 'word', syllables: syllables(match[0]) });
    last = match.index + match[0].length;
  }
  if (last < text.length) result.push({ kind: 'text', text: text.slice(last) });
  return result;
}
