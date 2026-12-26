import { hasTerm, searchKey, searchTerms } from '../../core/text-match';
import { TOPICS, type Topic } from './topics';

/**
 * The ready topics that have every typed word: by title and key words, and only when there is none,
 * by the words on the board. «Лікар» is the topic, not each board with a doctor on it.
 */
export function searchTopics(query: string): Topic[] {
  const terms = searchTerms(query);
  if (!terms.length) return [];
  const having = (textOf: (topic: Topic) => readonly string[]) =>
    TOPICS.filter((topic) => {
      const key = searchKey(textOf(topic).join(' '));
      return terms.every((term) => hasTerm(key, term));
    });
  const named = having(({ title, keywords = [] }) => [title, ...keywords]);
  return named.length
    ? named
    : having(({ title, keywords = [], words }) => [title, ...keywords, ...words]);
}
