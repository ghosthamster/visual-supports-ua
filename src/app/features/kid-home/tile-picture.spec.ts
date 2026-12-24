import { describe, expect, it } from 'vitest';
import type { Board, Story } from '../../core/models';
import type { Scale } from '../../core/scale';
import type { TalkBoard } from '../../core/talk-board';
import { findPin } from '../../data/vocabulary-pins';
import { BOARD_TEMPLATES } from '../library/board-templates.gallery';
import { buildScaleFromTemplate, SCALE_TEMPLATES } from '../scales/scale-templates';
import { SHELTER_SCALE_TEMPLATE } from '../shelter/shelter-data';
import { STORY_TEMPLATES } from '../stories/story-templates';
import { starter, TOPICS } from '../talk/topics';
import {
  boardPicture,
  FRIGHTENING_PICTURES,
  GENERIC_PICTURES,
  READY_PICTURES,
  scalePicture,
  storyPicture,
  talkPicture,
} from './tile-picture';

/** Pictures only the copies saved before the ready item was corrected still have. */
const OLDER_COPIES = new Set([
  'Лягти спати: ліжко',
  'Їхати автобусом: автобус',
  'Перерва в школі: перерва',
]);

const pin = (word: string) => `arasaac:${findPin(word)!.arasaacId}`;

function board(title: string, words: readonly (string | [string, string])[]): Board {
  return {
    title,
    items: words.map((spec) => {
      const [word, label] = typeof spec === 'string' ? [spec, spec] : spec;
      return { symbolId: word.startsWith('arasaac:') ? word : pin(word), label, done: false };
    }),
  } as unknown as Board;
}
const story = (title: string, ids: readonly string[]) =>
  ({ title, pages: ids.map((id) => ({ symbolIds: [id], text: '' })) }) as unknown as Story;
const talk = (title: string, cells: TalkBoard['cells'], size: TalkBoard['size'] = '4×4') =>
  ({ title, cells, size }) as TalkBoard;
const cell = (word: string) => ({ symbolId: pin(word), label: word });
const scale = (title: string, ids: readonly (string | null)[]) =>
  ({ title, levels: ids.map((symbolId) => ({ symbolId })) }) as unknown as Scale;

/** Every ready item as it is stored, with the picture its tile gets. */
const READY = {
  board: BOARD_TEMPLATES.filter((t) => t.steps.length).map((t) => {
    const item = board(
      t.title,
      t.steps.map((s) => [s.word, s.label ?? s.word]),
    );
    return { title: t.title, ids: item.items.map((i) => i.symbolId), tile: boardPicture(item) };
  }),
  story: STORY_TEMPLATES.map((t) => {
    const ids = t.pages.flatMap((page) => page.words.map(pin));
    return { title: t.title, ids, tile: storyPicture(story(t.title, ids)) };
  }),
  talk: TOPICS.map((t) => {
    const { cells } = starter(t);
    const ids = cells.flatMap((c) => (c ? [c.symbolId] : []));
    return { title: t.title, ids, tile: talkPicture(talk(t.title, cells)) };
  }),
  scale: [...SCALE_TEMPLATES, SHELTER_SCALE_TEMPLATE].map((t) => {
    const ids = buildScaleFromTemplate(t).levels.map((l) => l.symbolId!);
    return { title: t.title, ids, tile: scalePicture(scale(t.title, ids)) };
  }),
};
const tileOf = (kind: keyof typeof READY, title: string) =>
  READY[kind].find((item) => item.title === title)?.tile;

describe('tile pictures', () => {
  it('the tables name real dictionary words, ready titles and pictures those items have', () => {
    for (const [word, id] of Object.entries(GENERIC_PICTURES)) {
      expect(findPin(word)?.arasaacId, word).toBe(id);
    }
    for (const kind of Object.keys(READY_PICTURES) as (keyof typeof READY)[]) {
      for (const [title, pins] of Object.entries(READY_PICTURES[kind])) {
        const ready = READY[kind].find((item) => item.title === title);
        expect(ready, `${kind} «${title}»`).toBeDefined();
        for (const [word, id] of Object.entries(pins)) {
          expect(findPin(word)?.arasaacId, word).toBe(id);
          if (OLDER_COPIES.has(`${title}: ${word}`)) continue;
          expect(ready!.ids, `${title}: ${word}`).toContain(`arasaac:${id}`);
        }
        expect(ready!.tile, title).toBe(`arasaac:${Object.values(pins)[0]}`);
      }
    }
  });

  it('no ready item uses a frightening picture', () => {
    for (const { title, ids } of Object.values(READY).flat()) {
      for (const id of FRIGHTENING_PICTURES) expect(ids, title).not.toContain(`arasaac:${id}`);
    }
  });

  it('a ready item shows its topic, not a word that begins every board', () => {
    const generic = new Set(Object.values(GENERIC_PICTURES).map((id) => `arasaac:${id}`));
    // These are about the word itself.
    const meant = new Set(['Я прошу про допомогу', 'Я ввічливо кажу «ні»', 'Базові слова']);
    for (const { title, tile } of Object.values(READY).flat()) {
      expect(tile, title).toBeTruthy();
      if (!meant.has(title)) expect(generic.has(tile!), title).toBe(false);
    }
    expect(tileOf('talk', 'Лікар')).toBe(pin('лікар'));
    expect(tileOf('scale', 'Мій біль')).toBe(pin('мені боляче'));
  });

  it('the evening board and the bedtime board have different pictures', () => {
    expect(tileOf('board', 'Лягти спати')).not.toBe(tileOf('board', 'Вечірня рутина'));
  });

  it('the shelter pack has five different pictures', () => {
    const tiles = [
      tileOf('board', 'Укриття під час тривоги'),
      tileOf('talk', 'Укриття'),
      tileOf('scale', 'Як я почуваюся'),
      tileOf('story', 'Коли звучить тривога'),
      tileOf('story', 'Ми в укритті'),
    ];
    expect(tiles).toEqual([
      pin('укриття'),
      pin('тримати за руку'),
      pin('спокійний'),
      pin('повітряна тривога'),
      pin('у безпеці'),
    ]);
  });

  it('copies already on a device: calm shelter tiles and the pain picture', () => {
    const old = ['arasaac:6891', 'arasaac:36357', 'arasaac:37549'];
    expect(boardPicture(board('Укриття під час тривоги', old))).toBe('arasaac:36357');
    expect(storyPicture(story('Ми в укритті', ['arasaac:37549', 'arasaac:12260']))).toBe(
      'arasaac:12260',
    );
    const pain = [5397, 2789, 28753, 2367, 2467].map((id) => `arasaac:${id}`);
    expect(scalePicture(scale('Мій біль', pain))).toBe('arasaac:2367');
    // Renamed: the blast is still passed over while there is anything else, and used when not.
    expect(storyPicture(story('Наше укриття', ['arasaac:37549', 'arasaac:25082']))).toBe(
      'arasaac:25082',
    );
    expect(storyPicture(story('Наше укриття', ['arasaac:37549']))).toBe('arasaac:37549');
  });

  it('finds the picture of a copy and of another skin or hair colour', () => {
    const cells = [cell('так'), { symbolId: 'arasaac:2467:black:red', label: 'мій лікар' }];
    expect(talkPicture(talk('Лікар (копія)', cells))).toBe('arasaac:2467:black:red');
    const meal = [cell('я хочу'), cell('хліб'), { symbolId: 'arasaac:2573:black', label: 'борщ' }];
    expect(talkPicture(talk('Їдальня (копія) (копія)', meal))).toBe('arasaac:2573:black');
  });

  it('falls back to the general rule when the teacher took the chosen picture out', () => {
    expect(talkPicture(talk('Їдальня', [cell('я хочу'), cell('хліб')]))).toBe(pin('хліб'));
  });

  it("a teacher's own item: a picture the title names, else the first telling one", () => {
    const cells = [cell('я хочу'), cell('вода'), cell('парк')];
    expect(talkPicture(talk('Наш парк!', cells))).toBe(pin('парк'));
    expect(talkPicture(talk('Паркан', cells))).toBe(pin('вода'));
    expect(talkPicture(talk('constructor', cells))).toBe(pin('вода'));
    expect(talkPicture(talk('Мої слова', [cell('так'), cell('ні')]))).toBe(pin('так'));
    const photo = { symbolId: 'photo:1', label: 'кіт' };
    expect(talkPicture(talk('Мої слова', [cell('так'), photo]))).toBe('photo:1');
  });

  it('a title that also has a generic word shows the other one', () => {
    const cells = [cell('я хочу'), cell('вода'), cell('гратися')];
    expect(talkPicture(talk('Я хочу гратися', cells))).toBe(pin('гратися'));
    // Nothing else is named: the title is about the word itself.
    expect(talkPicture(talk('Я кажу «стоп»', [cell('вода'), cell('стоп')]))).toBe(pin('стоп'));
  });

  it("the teacher's photo of what the title names wins over the chosen picture", () => {
    const photo = { symbolId: 'photo:1', label: 'Їдальня' };
    expect(talkPicture(talk('Їдальня', [cell('суп'), photo]))).toBe('photo:1');
    expect(talkPicture(talk('Їдальня', [{ ...photo, label: 'Оля' }, cell('суп')]))).toBe(
      pin('суп'),
    );
  });

  it('never uses a cell the board does not show', () => {
    const cells = [cell('так'), null, null, null, cell('лікар')];
    expect(talkPicture(talk('Лікар', cells, '2×2'))).toBe(pin('так'));
  });

  it('a scale shows its middle level, then the nearest one with a picture', () => {
    expect(scalePicture(scale('Мій день', ['a', 'b', 'c', 'd', 'e']))).toBe('c');
    expect(scalePicture(scale('Мій день', ['a', null, null, null, null]))).toBe('a');
    expect(scalePicture(scale('Мій день', [null, null, null]))).toBeNull();
  });
});
