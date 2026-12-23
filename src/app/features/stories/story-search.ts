import type { Story } from '../../core/models';
import { dictionaryKey, sameWord, words } from '../../core/text-match';
import { STORY_TEMPLATES, type StoryCategoryId, type StoryTemplate } from './story-templates';

export type StoryCategoryFilter = StoryCategoryId | 'all';

/** What a story is searched by: `main` counts before `body` when results are ordered. */
interface SearchText {
  title: string;
  main: readonly string[];
  body: readonly string[];
}

/** Apostrophes are left out, so «здоровя» finds «здоров’я» whichever sign the keyboard typed. */
function key(text: string): string {
  return dictionaryKey(text).replaceAll("'", '');
}

function searchText(title: string, main: readonly string[], body: readonly string[]): SearchText {
  return {
    title: key(title),
    main: words(key([title, ...main].join(' '))),
    body: words(key(body.join(' '))),
  };
}

/**
 * The same word in another form, as in picture search, but stricter, because a story has a whole
 * text to match by accident: a short word such as «про» or «під» does not match every longer word
 * that starts with it («прогулянка»), and longer words share four letters («лікар», not «лікоть»).
 */
function matchesWord(word: string, typed: string): boolean {
  if (word.startsWith(typed)) return true;
  if (word.length < 4 || !sameWord(word, typed)) return false;
  return Math.min(word.length, typed.length) < 5 || word.slice(0, 4) === typed.slice(0, 4);
}

/** 0: every typed word is in the title or the key words; 1: some only in the text; else Infinity. */
function rank(text: SearchText, query: string): number {
  if (text.title.includes(query)) return 0;
  const typed = words(query);
  if (!typed.length) return Infinity;
  const inMain = (term: string) => text.main.some((word) => matchesWord(word, term));
  if (typed.every(inMain)) return 0;
  return typed.every((term) => inMain(term) || text.body.some((word) => matchesWord(word, term)))
    ? 1
    : Infinity;
}

/** The items that match, best first, otherwise in their own order. An empty query keeps them all. */
function search<T>(items: readonly T[], query: string, textOf: (item: T) => SearchText): T[] {
  const wanted = key(query);
  if (!wanted) return [...items];
  return items
    .map((item) => ({ item, rank: rank(textOf(item), wanted) }))
    .filter((match) => Number.isFinite(match.rank))
    .sort((a, b) => a.rank - b.rank)
    .map((match) => match.item);
}

const templateTexts = new Map<string, SearchText>();

function templateText(template: StoryTemplate): SearchText {
  let text = templateTexts.get(template.id);
  if (!text) {
    text = searchText(
      template.title,
      [template.summary, ...template.keywords],
      template.pages.map((page) => page.text),
    );
    templateTexts.set(template.id, text);
  }
  return text;
}

export function searchReadyStories(query: string): StoryTemplate[] {
  return search(STORY_TEMPLATES, query, templateText);
}

export function searchSavedStories(stories: readonly Story[], query: string): Story[] {
  return search(stories, query, (story) =>
    searchText(
      story.title,
      [],
      story.pages.map((page) => page.text),
    ),
  );
}

export function inCategory(template: StoryTemplate, category: StoryCategoryFilter): boolean {
  return category === 'all' || template.categories.includes(category);
}
