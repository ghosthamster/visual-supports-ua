import { ARASAAC_ATTRIBUTION, SymbolRecord } from '../../core/models';
import { TalkCell } from '../../core/talk-board';
import { createCardItemFromEntry, resolveVocabularyEntry } from '../card-sets/card-sets.data';

export interface Topic {
  title: string;
  words: string[];
  preview: number;
}

export const TOPICS: Topic[] = [
  {
    title: 'Їдальня',
    preview: 4,
    words: [
      'я хочу',
      'їсти',
      'пити',
      'ще',
      'суп',
      'каша',
      'хліб',
      'вода',
      'допоможи',
      'не хочу',
      'готово',
      'дякую',
    ],
  },
  {
    title: 'Урок',
    preview: 4,
    words: [
      'я хочу',
      'запитати',
      'допоможи',
      'перерва',
      'читати',
      'писати',
      'рахувати',
      'малювати',
      'покажи',
      'не розумію',
      'ще раз',
      'готово',
    ],
  },
  {
    title: 'Туалет і гігієна',
    preview: 8,
    words: [
      'піти в туалет',
      'допоможи',
      'мені боляче',
      'чекати',
      'туалетний папір',
      'змити воду',
      'мило',
      'вода',
      'мити руки',
      'рушник',
      'витерти руки',
      'готово',
    ],
  },
  {
    title: 'Майданчик',
    preview: 4,
    words: [
      'я хочу',
      'гратися',
      'ще',
      'стоп',
      'гойдалка',
      'гірка',
      "м'яч",
      'пісочниця',
      'моя черга',
      'твоя черга',
      'допоможи',
      'додому',
    ],
  },
  {
    title: 'Мої почуття',
    preview: 0,
    words: [
      'веселий',
      'сумний',
      'сердитий',
      'наляканий',
      'спокійний',
      'втомлений',
      'тривожно',
      'мені боляче',
      'холодно',
      'жарко',
      'допоможи',
      'перерва',
    ],
  },
  {
    title: 'Базові слова',
    preview: 6,
    words: [
      'я',
      'хочу',
      'ще',
      'не',
      'допоможи',
      'стоп',
      'так',
      'ні',
      'готово',
      'дай',
      'будь ласка',
      'дякую',
    ],
  },
];

// The dictionary pins these concepts as a noun or a whole phrase.
// Keep the shorter AAC labels on the board only.
const corePictures = new Map([
  ['я', 'дитина'],
  ['хочу', 'я хочу'],
  ['не', 'не хочу'],
]);

export function starter(topic: Topic) {
  const pictures: SymbolRecord[] = [];
  const cells = topic.words.map((label): TalkCell => {
    const entry = resolveVocabularyEntry(corePictures.get(label) ?? label);
    const card = entry && createCardItemFromEntry(entry);
    if (!card) throw new Error('У словнику немає малюнка для слова «' + label + '».');
    const symbolId = 'arasaac:' + card.arasaacId;
    pictures.push({
      id: symbolId,
      source: 'arasaac',
      sourceId: String(card.arasaacId),
      labelUk: card.label,
      keywords: [card.label],
      imageUrl: card.imageUrl,
      attribution: ARASAAC_ATTRIBUTION,
    });
    return { symbolId, label, group: card.fitzgeraldGroup };
  });
  return { cells, pictures };
}
