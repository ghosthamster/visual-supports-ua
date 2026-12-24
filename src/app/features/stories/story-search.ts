import type { Story } from '../../core/models';
import { searchKey as key, words } from '../../core/text-match';
import {
  STORY_CATEGORIES,
  STORY_TEMPLATES,
  type StoryCategoryId,
  type StoryTemplate,
} from './story-templates';

export type StoryCategoryFilter = StoryCategoryId | 'all';

/** What a story is searched by, the most telling field first. */
type SearchText = readonly (readonly string[])[] & { title?: string };

/** Longer queries are cut: nobody types them, and the query is kept in the address. */
export const MAX_QUERY_LENGTH = 100;

function searchText(title: string, ...others: readonly string[][]): SearchText {
  const fields = [[title], ...others].map((texts) => words(key(texts.join(' '))));
  return Object.assign(fields, { title: key(title) });
}

/** Endings of Ukrainian nouns, adjectives and verbs, the empty one included. */
const ending =
  /^(?:[аеєиіїоуюяйь]?|[оеє]м|[оеє]ю|[ая]ми?|[ая]х|[іїе][вй]|ий|[иі]м|[иії]х|[иії]ми|о(?:го|му|ї)|(?:[аяиі]|ува|юва)?(?:ти|в|ла|ло|ли)|[уюаяиї]?ть|[еєиї](?:ш|мо|те))(?:ся|сь)?$/u;
/** Forms of the nouns in -ка: «іграшка», «іграшок», «іграшці». */
const kaEnding = /^(?:ок|ек|к[аиуо]|кою|ка(?:м|ми|х)|ці)$/u;
const minStem = 3;

/**
 * How well a word of a story answers a typed one: 0 the same word, 1 another form of it, 2 it
 * begins with what was typed; Infinity when it is a different word.
 *
 * Picture search only compares beginnings (`sameWord`). A story has a whole text to match by
 * accident, so here what follows the common beginning must be an ending in both words: «книжка»
 * and «книжками», but not «кров» and «крок», or «переїзд» and «перед».
 */
function distance(word: string, typed: string): number {
  if (word === typed) return 0;
  let stem = 0;
  while (stem < word.length && word[stem] === typed[stem]) stem++;
  if (stem >= minStem) {
    const rests = [word.slice(stem), typed.slice(stem)];
    if ([ending, kaEnding].some((pattern) => rests.every((rest) => pattern.test(rest)))) return 1;
  }
  return word.startsWith(typed) ? 2 : Infinity;
}

const distances = 3;

/** The best place a typed word is found in: an earlier field first, then the closer word. */
function wordRank(text: SearchText, typed: string): number {
  for (const [index, field] of text.entries()) {
    const nearest = Math.min(...field.map((word) => distance(word, typed)));
    if (Number.isFinite(nearest)) return index * distances + nearest;
  }
  return Infinity;
}

/** Lower is better; Infinity when some typed word is nowhere in the story. */
function rank(text: SearchText, query: string): number {
  const all = words(query);
  // «до», «у» or a letter just begun would match nearly every story, or none.
  const long = all.filter((word) => word.length >= minStem);
  const typed = long.length ? long : all;
  const byWords = typed.length ? Math.max(...typed.map((word) => wordRank(text, word))) : Infinity;
  // Any part of the title counts too, after the titles that have the word itself.
  return text.title!.includes(query) ? Math.min(byWords, distances - 1) : byWords;
}

/** The items that match, best first, otherwise in their own order. An empty query keeps them all. */
function search<T>(items: readonly T[], query: string, textOf: (item: T) => SearchText): T[] {
  const wanted = key(query.slice(0, MAX_QUERY_LENGTH));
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
      STORY_CATEGORIES.filter(({ id }) => inCategory(template, id)).map(({ title }) => title),
    );
    templateTexts.set(template.id, text);
  }
  return text;
}

export function searchReadyStories(query: string): StoryTemplate[] {
  return search(STORY_TEMPLATES, query, templateText);
}

export function searchSavedStories(
  stories: readonly Story[],
  query: string,
  childNames: ReadonlyMap<string, string> = new Map(),
): Story[] {
  return search(stories, query, (story) =>
    searchText(
      story.title,
      [childNames.get(story.childProfileId ?? '') ?? ''],
      story.pages.map((page) => page.text),
    ),
  );
}

/** True when a typed word is, or begins, the name of a child: such a search stays off the address. */
export function namesAChild(query: string, childNames: Iterable<string>): boolean {
  const names = [...childNames].flatMap((name) => words(key(name)));
  return words(key(query)).some((typed) =>
    names.some((name) => Number.isFinite(distance(name, typed))),
  );
}

export function inCategory(template: StoryTemplate, category: StoryCategoryFilter): boolean {
  return category === 'all' || template.categories.includes(category);
}
