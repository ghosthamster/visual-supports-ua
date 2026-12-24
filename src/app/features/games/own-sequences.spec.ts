import { describe, expect, it } from 'vitest';
import type { Board, BoardItem, SymbolRecord } from '../../core/models';
import { fitsPlace } from '../activities/sequences';
import { chosenSchedules, DEFAULT_CONFIG, type GameConfig, playableSequences } from './game-config';
import { ownPictureIds, ownSequence, playableSchedules } from './own-sequences';

const photo = (id: string, labelUk = 'фото ' + id): SymbolRecord => ({
  id,
  source: 'photo',
  sourceId: '',
  labelUk,
  keywords: [],
  attribution: '',
  imageBlob: new Blob(['x']),
});
const step = (symbolId: string | null, label?: string): BoardItem => ({
  symbolId,
  label,
  done: false,
});
const schedule = (items: BoardItem[], changes: Partial<Board> = {}): Board => ({
  id: 'dishes',
  type: 'schedule',
  title: 'Як ми миємо посуд',
  items,
  style: {} as Board['style'],
  createdAt: 1,
  updatedAt: 1,
  ...changes,
});
const records = (...list: SymbolRecord[]) => new Map(list.map((record) => [record.id, record]));
const dishes = schedule([step('a', 'Беру губку'), step(null), step('b'), step(null, 'Витираю')]);
const own = (ids: string[]): GameConfig => ({
  ...DEFAULT_CONFIG,
  game: 'sequence',
  sequence: { ...DEFAULT_CONFIG.sequence, all: false, own: ids },
});

describe('own sequences', () => {
  it('offers schedules with 3 to 8 filled steps, whose order can be wrong', () => {
    const steps = (count: number) => Array.from({ length: count }, (_, i) => step('p' + i));
    const offered = (board: Board) => playableSchedules([board]).length === 1;
    expect([2, 3, 8, 9].map((count) => offered(schedule(steps(count))))).toEqual([
      false,
      true,
      true,
      false,
    ]);
    expect(offered(dishes)).toBe(true);
    expect(offered(schedule(steps(4), { type: 'choice' }))).toBe(false);
    expect(offered(schedule([step('a'), step('a'), step('a'), step('b')]))).toBe(false);
  });

  it('keeps the captions as written, in order, and plays a step without a picture as words', () => {
    const sequence = ownSequence(dishes, records(photo('a'), photo('b', 'мию тарілку')))!;
    expect(sequence.title).toBe('Як ми миємо посуд');
    expect(sequence.steps.map(({ label }) => label)).toEqual([
      'Беру губку',
      'мию тарілку',
      'Витираю',
    ]);
    expect(sequence.steps.map(({ symbol }) => symbol?.id)).toEqual(['a', 'b', undefined]);
    // Shown even when the teacher hides captions: this card has nothing else.
    expect(sequence.steps.map(({ captioned }) => captioned)).toEqual([false, false, true]);
    expect(ownPictureIds([dishes])).toEqual(['a', 'b']);
  });

  it('takes the recordings of the steps along, and an equal card keeps its own', () => {
    const board = schedule([
      { ...step('a', 'Урок'), recordingId: 'one' },
      step('b'),
      { ...step('a', 'Урок'), recordingId: 'two' },
    ]);
    const { steps } = ownSequence(board, records(photo('a'), photo('b')))!;
    expect(steps.map(({ recordingId }) => recordingId)).toEqual(['one', undefined, 'two']);
  });

  it('waits for a loading picture, and plays the caption when one is gone', () => {
    expect(ownSequence(dishes, records(photo('a')))).toBeNull();
    const missing = new Map<string, SymbolRecord | null>([
      ['a', null],
      ['b', photo('b')],
    ]);
    expect(ownSequence(dishes, missing)!.steps[0]).toMatchObject({
      label: 'Беру губку',
      symbol: undefined,
      captioned: true,
    });
    // Neither a picture nor a caption: nothing to put on the card.
    expect(ownSequence(dishes, new Map([...missing, ['b', null] as const]))).toBeNull();
  });

  it('plays the caption of a picture that could not be downloaded', () => {
    const address = { ...photo('b', 'мию тарілку'), imageBlob: undefined };
    const { steps } = ownSequence(dishes, records(photo('a'), address))!;
    expect(steps[1]).toMatchObject({ label: 'мию тарілку', symbol: undefined, captioned: true });
  });

  it('leaves out a schedule whose cards are all the same once the pictures are gone', () => {
    const lessons = schedule([step('a', 'Урок'), step('b', 'Урок'), step('c', 'урок')]);
    expect(playableSchedules([lessons])).toHaveLength(1);
    expect(ownSequence(lessons, records(photo('a'), photo('b'), photo('c')))).not.toBeNull();
    expect(ownSequence(lessons, new Map(['a', 'b', 'c'].map((id) => [id, null])))).toBeNull();
  });

  it('has a strict order, except between cards that look the same', () => {
    const day = schedule([step('a', 'Урок'), step('b', 'Перерва'), step('a'), step('a', 'Іду')]);
    const { steps } = ownSequence(day, records(photo('a', 'урок'), photo('b')))!;
    expect(fitsPlace(steps, 0, 2)).toBe(true);
    expect(fitsPlace(steps, 2, 0)).toBe(true);
    expect(fitsPlace(steps, 0, 1)).toBe(false);
    expect(fitsPlace(steps, 3, 0)).toBe(false);
    // One picture with two meanings: only the caption tells the cards apart.
    expect(steps.map(({ captioned }) => captioned)).toEqual([true, false, true, true]);
  });

  it('comes before the ready ones, and a deleted or changed schedule is skipped', () => {
    const loaded = records(photo('a'), photo('b'));
    const config = own(['gone', 'dishes']);
    expect(playableSequences(config, loaded, [dishes]).map(({ id }) => id)).toEqual(['own:dishes']);
    expect(playableSequences(config, loaded, [])).toEqual([]);
    expect(chosenSchedules(config, [schedule([step('a')])])).toEqual([]);
    expect(chosenSchedules(own([]), [dishes])).toEqual([]);
  });
});
