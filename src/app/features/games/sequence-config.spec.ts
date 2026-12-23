import { afterEach, describe, expect, it } from 'vitest';
import { vocabularyPicture } from '../activities/activity-config';
import { BUILTIN_SEQUENCES } from '../activities/sequences';
import {
  chosenSequences,
  DEFAULT_CONFIG,
  GAMES,
  type GameConfig,
  loadGames,
  playableSequences,
  requiredCounts,
  sequenceKey,
  sequenceKeys,
  STORAGE_KEY,
} from './game-config';

const config = (changes: Partial<GameConfig['sequence']> = {}, steps = 0): GameConfig => ({
  ...DEFAULT_CONFIG,
  game: 'sequence',
  counts: { ...DEFAULT_CONFIG.counts, sequence: steps },
  sequence: { ...DEFAULT_CONFIG.sequence, ...changes },
});
const restore = (value: unknown) => {
  sessionStorage.setItem(STORAGE_KEY, JSON.stringify(value));
  return loadGames(sessionStorage);
};
const everything = (keys: string[]) =>
  new Map(keys.map((key) => [key, vocabularyPicture(key) ?? null]));

describe('«Що спочатку?» settings', () => {
  afterEach(() => sessionStorage.removeItem(STORAGE_KEY));

  it('is the fifth game and starts with every step, all sequences and errorless help', () => {
    expect(GAMES.map((game) => game.id)).toEqual(['pairs', 'odd', 'sort', 'show', 'sequence']);
    expect(GAMES[4].title).toBe('Що спочатку?');
    expect(DEFAULT_CONFIG.counts.sequence).toBe(0);
    expect(DEFAULT_CONFIG.sequence).toEqual({
      all: true,
      ids: [],
      own: [],
      errorless: true,
    });
    expect(requiredCounts(config())).toEqual([]);
  });

  it('keeps settings saved before the game existed, and adds the defaults', () => {
    const old = {
      ...DEFAULT_CONFIG,
      game: 'sort' as const,
      speech: true,
      counts: { pairs: 6, odd: 4, sort: 3, show: 5 },
      sequence: undefined,
    };
    const restored = restore(old);
    expect(restored.game).toBe('sort');
    expect(restored.speech).toBe(true);
    expect(restored.counts).toEqual({ pairs: 6, odd: 4, sort: 3, show: 5, sequence: 0 });
    expect(restored.sequence).toEqual(DEFAULT_CONFIG.sequence);
  });

  it('restores chosen sequences, dropping ones that no longer exist', () => {
    const [first, , third] = BUILTIN_SEQUENCES;
    const restored = restore(
      config({ all: false, ids: [third.id, 'gone', first.id], errorless: false }, 3),
    );
    expect(restored.game).toBe('sequence');
    expect(restored.counts.sequence).toBe(3);
    expect(restored.sequence).toEqual({
      all: false,
      ids: [first.id, third.id],
      own: [],
      errorless: false,
    });
  });

  it.each([
    ['a step count that is not offered', config({}, 4)],
    ['a sequence setting of the wrong type', { ...config(), sequence: 'all' }],
    ['no errorless flag', { ...config(), sequence: { all: true, ids: [] } }],
    [
      'ids that are not a list',
      { ...config(), sequence: { all: false, ids: 'a', errorless: true } },
    ],
  ])('falls back to the defaults for %s', (_name, saved) => {
    expect(restore(saved)).toEqual(DEFAULT_CONFIG);
  });

  it('keeps ids of own schedules, and adds none to settings saved before they existed', () => {
    expect(restore(config({ own: ['b', 'a', 'b'] })).sequence.own).toEqual(['b', 'a']);
    const older = { all: true, ids: [], errorless: true };
    expect(restore({ ...config(), sequence: older }).sequence.own).toEqual([]);
    for (const [own, kept] of [
      ['a', []],
      [null, []],
      [[1, null, { id: 'a' }, 'a'], ['a']],
    ]) {
      expect(restore({ ...config(), sequence: { ...older, own } }).sequence.own).toEqual(kept);
    }
  });

  it('chooses all sequences in order, or only the ticked ones', () => {
    expect(chosenSequences(config())).toEqual(BUILTIN_SEQUENCES);
    const [first, second, third] = BUILTIN_SEQUENCES;
    expect(chosenSequences(config({ all: false, ids: [third.id, first.id] }))).toEqual([
      first,
      third,
    ]);
    expect(chosenSequences(config({ all: false, ids: [] }))).toEqual([]);
    expect(chosenSequences(config({ all: true, ids: [second.id] }))).toEqual(BUILTIN_SEQUENCES);
  });

  it('asks for each picture once, even when sequences share a step', () => {
    const keys = sequenceKeys(config());
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toContain(sequenceKey('мити руки'));
    const [first] = BUILTIN_SEQUENCES;
    expect(sequenceKeys(config({ all: false, ids: [first.id] }))).toEqual(
      first.steps.map(({ word }) => sequenceKey(word)),
    );
  });

  it('plays only sequences whose pictures have all loaded', () => {
    const keys = sequenceKeys(config());
    const loaded = everything(keys);
    const playable = playableSequences(config(), loaded);
    expect(playable.map(({ id }) => id)).toEqual(BUILTIN_SEQUENCES.map(({ id }) => id));
    const [first, second] = BUILTIN_SEQUENCES;
    expect(playable[0].steps.map((step) => step.word)).toEqual(first.steps.map((s) => s.word));
    expect(playable[0].steps.map((step) => step.label)).toEqual(first.steps.map((s) => s.label));

    // A picture that failed to load, or is still pending, keeps that one sequence out.
    const failed = new Map(loaded).set(sequenceKey(first.steps[1].word), null);
    const pending = new Map(loaded);
    pending.delete(sequenceKey(first.steps[2].word));
    for (const records of [failed, pending]) {
      const ids = playableSequences(config(), records).map(({ id }) => id);
      expect(ids).not.toContain(first.id);
      expect(ids).toContain(second.id);
    }
    expect(playableSequences(config({ all: false, ids: [] }), loaded)).toEqual([]);
  });

  it('needs only the pictures of the shown steps, so a missing later one does not bar a short game', () => {
    const [first] = BUILTIN_SEQUENCES;
    const loaded = everything(sequenceKeys(config()));
    const lastMissing = new Map(loaded).set(sequenceKey(first.steps.at(-1)!.word), null);
    // Every step is shown, so the sequence waits for its last picture.
    expect(playableSequences(config(), lastMissing).map(({ id }) => id)).not.toContain(first.id);
    // The first three are shown: the same state is enough, and the order is kept.
    const short = playableSequences(config({}, 3), lastMissing).find(({ id }) => id === first.id)!;
    expect(short.steps.slice(0, 3).map((step) => step.word)).toEqual(
      first.steps.slice(0, 3).map((step) => step.word),
    );
    // A hole inside the shown steps still keeps the sequence out.
    const holeInside = new Map(loaded).set(sequenceKey(first.steps[1].word), null);
    expect(playableSequences(config({}, 3), holeInside).map(({ id }) => id)).not.toContain(
      first.id,
    );
  });
});
