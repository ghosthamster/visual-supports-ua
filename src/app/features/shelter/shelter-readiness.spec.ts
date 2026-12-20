import type { Board, Story } from '../../core/models';
import type { Scale } from '../../core/scale';
import type { TalkBoard } from '../../core/talk-board';
import {
  type ShelterCheck,
  type ShelterItems,
  shelterStatus,
  shelterStatusText,
  shelterSymbolIds,
  shelterVoiceTexts,
} from './shelter-readiness';

const board = {
  items: [
    { symbolId: 'arasaac:1', label: 'тривога', done: false },
    { symbolId: null, label: 'порожньо', done: false },
    { symbolId: 'arasaac:2', label: 'навушники', done: false },
  ],
  reward: { symbolId: 'arasaac:3', done: false },
} as unknown as Board;
const talk = {
  size: '2×2',
  cells: [
    { symbolId: 'arasaac:2', label: 'допоможи' },
    null,
    { symbolId: 'arasaac:4', label: 'вода' },
    { symbolId: 'arasaac:5', label: 'чекати' },
    // Hidden by a smaller size: not shown, not spoken.
    { symbolId: 'arasaac:6', label: 'схований' },
  ],
} as unknown as TalkBoard;
const scale = {
  levels: [
    { number: 1, label: 'Спокійно', symbolId: 'arasaac:7', strategy: 'Я сиджу поруч із дорослим.' },
    { number: 2, label: 'Тривожно', symbolId: null },
  ],
} as unknown as Scale;
const story = (text: string, ...symbolIds: string[]) =>
  ({
    pages: [
      { symbolIds, text },
      { symbolIds: [], text: '  ' },
    ],
  }) as unknown as Story;

type Voice = NonNullable<ShelterCheck['voice']>;

describe('shelter readiness', () => {
  const items: ShelterItems = {
    board,
    talk,
    scale,
    stories: [
      story('Звучить тривога.', 'arasaac:1', 'arasaac:8'),
      story('Ми в укритті.', 'arasaac:8'),
    ],
  };

  describe('what the pack needs', () => {
    it('lists each picture once, from every item, without gaps or hidden cells', () => {
      expect(shelterSymbolIds(items).sort()).toEqual(
        [
          'arasaac:1',
          'arasaac:2',
          'arasaac:3',
          'arasaac:4',
          'arasaac:5',
          'arasaac:7',
          'arasaac:8',
        ].sort(),
      );
      expect(shelterSymbolIds({ stories: [] })).toEqual([]);
    });

    it('lists what is said aloud: talk words, scale number, label and step, story pages', () => {
      expect(shelterVoiceTexts(items)).toEqual([
        'допоможи',
        'вода',
        'чекати',
        'один',
        'Спокійно',
        'Я сиджу поруч із дорослим.',
        'два',
        'Тривожно',
        'Звучить тривога.',
        'Ми в укритті.',
      ]);
    });

    it('the schedule says nothing aloud, so its steps are not in the list', () => {
      expect(shelterVoiceTexts({ board, stories: [] })).toEqual([]);
    });
  });

  describe('status', () => {
    const voice = (over: Partial<Voice> = {}): Voice => ({
      controlled: true,
      manifestRead: true,
      missingFiles: 0,
      texts: 10,
      ...over,
    });

    it('is ready when every picture is stored and every voice file is cached', () => {
      const status = shelterStatus({ missingPictures: 0, voice: voice() });
      expect(status).toEqual({ kind: 'ready' });
      expect(shelterStatusText(status)).toBe('Готово до роботи без інтернету');
    });

    it('counts pictures and voice files that are still to be stored', () => {
      const status = shelterStatus({ missingPictures: 2, voice: voice({ missingFiles: 3 }) });
      expect(status).toEqual({ kind: 'incomplete', count: 5 });
      expect(shelterStatusText(status)).toBe('Не все збережено: 5');
      expect(shelterStatus({ missingPictures: 0, voice: voice({ missingFiles: 1 }) })).toEqual({
        kind: 'incomplete',
        count: 1,
      });
      expect(shelterStatus({ missingPictures: 4, voice: undefined })).toEqual({
        kind: 'incomplete',
        count: 4,
      });
    });

    it('is not ready when the voice list could not be read: every voiced text is unverified', () => {
      expect(shelterStatus({ missingPictures: 0, voice: voice({ manifestRead: false }) })).toEqual({
        kind: 'incomplete',
        count: 10,
      });
    });

    it('does not claim offline voices without a service worker', () => {
      const status = shelterStatus({ missingPictures: 0, voice: voice({ controlled: false }) });
      expect(status).toEqual({ kind: 'no-worker' });
      expect(shelterStatusText(status)).not.toContain('Готово');
      // Missing pictures still come first.
      expect(shelterStatus({ missingPictures: 1, voice: voice({ controlled: false }) })).toEqual({
        kind: 'incomplete',
        count: 1,
      });
    });

    it('is ready with no voiced text at all', () => {
      expect(shelterStatus({ missingPictures: 0, voice: undefined })).toEqual({ kind: 'ready' });
    });
  });
});
