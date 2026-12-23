import type { SymbolRecord } from '../../core/models';
import {
  getFitzgeraldSpec,
  resolveVocabularyEntry,
  startsWithInfinitive,
} from '../card-sets/card-sets.data';

/** Asks for a thing or a person: «Покажи, де яблуко». */
export const SHOW_WHERE = 'Покажи, де';
/** Asks for anything that «де» does not fit: «Покажи: читати». */
export const SHOW = 'Покажи';

/** Dictionary labels that are neither nouns nor filed as actions, so «де» would not fit them. */
const NOT_NOUNS: ReadonlySet<string> = new Set([
  'додому',
  'спочатку',
  'потім',
  'зараз',
  'позавчора',
  'вчора',
  'сьогодні',
  'завтра',
  'післязавтра',
  'щодня',
  'завжди',
  'часто',
  'іноді',
  'ніколи',
  'попередній',
  'як довго',
  'скільки років',
  'рано',
  'пізно',
  'опівдні',
  'я одужав',
  'руки на пояс',
  'руки вниз',
  'руки до плечей',
  'руки до ніг',
]);
/** «пів на першу», «минулого тижня»: when, not what. */
const TIME_PHRASE = /^(?:(?:пів|чверть) на|минулого|наступного) /u;

export interface ShowPrompt {
  /** What stands on the screen and what the device voice reads. */
  text: string;
  /** The parts that have their own voice files, in spoken order. */
  segments: [string, string];
}

export function showPrompt({ labelUk }: Pick<SymbolRecord, 'labelUk'>): ShowPrompt {
  const label = labelUk.trim();
  const category = resolveVocabularyEntry(label)?.category;
  const isAction = category
    ? getFitzgeraldSpec(category, label).group === 'actions'
    : startsWithInfinitive(label);
  return isAction || NOT_NOUNS.has(label) || TIME_PHRASE.test(label)
    ? { text: SHOW + ': ' + label, segments: [SHOW, label] }
    : { text: SHOW_WHERE + ' ' + label, segments: [SHOW_WHERE, label] };
}
