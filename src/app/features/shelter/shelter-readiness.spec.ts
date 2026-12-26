import type { Board, Story } from '../../core/models';
import type { Scale } from '../../core/scale';
import type { TalkBoard } from '../../core/talk-board';
import {
  type ShelterCheck,
  type ShelterItems,
  shelterRecordedTexts,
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

    it("finds the texts that a teacher's own recording speaks", () => {
      const recorded = {
        talk: {
          ...talk,
          cells: [
            { symbolId: 'arasaac:2', label: 'допоможи', recordingId: 'r1' },
            null,
            { symbolId: 'arasaac:4', label: 'вода' },
            { symbolId: 'arasaac:5', label: 'вода', recordingId: 'r2' },
          ],
        },
        scale: {
          levels: [
            { number: 1, label: 'Спокійно', strategy: 'Дихаю.', recordingId: 'r3' },
            { number: 2, label: 'Тривожно' },
          ],
        },
        stories: [
          {
            pages: [
              { symbolIds: [], text: ' Ми в укритті. ', recordingId: 'r4' },
              { symbolIds: [], text: 'Без запису.' },
            ],
          },
        ],
      } as unknown as ShelterItems;
      expect([...shelterRecordedTexts(recorded, new Set(['r1', 'r2', 'r3', 'r4']))].sort()).toEqual(
        ['допоможи', 'Спокійно', 'Дихаю.', 'Ми в укритті.'].sort(),
      );
      // «вода» is recorded in one cell only, so the other still needs a voice.
      expect(shelterRecordedTexts({ stories: [] }, new Set()).size).toBe(0);
    });

    it('the schedule says nothing aloud, so its steps are not in the list', () => {
      expect(shelterVoiceTexts({ board, stories: [] })).toEqual([]);
    });
  });

  describe('status', () => {
    const check = (over: Partial<ShelterCheck> = {}) =>
      shelterStatus({ missingPictures: 0, missingVoices: 0, unvoiced: 0, ...over });

    it('is ready when every picture and voice file is stored', () => {
      expect(check()).toEqual({ kind: 'ready' });
      expect(shelterStatusText(check())).toBe('Готово до роботи без інтернету');
    });

    it('counts pictures and voice files that are still to be stored', () => {
      const status = check({ missingPictures: 2, missingVoices: 3, unvoiced: 1 });
      expect(status).toEqual({ kind: 'incomplete', pictures: 2, voices: 3 });
      expect(shelterStatusText(status)).toBe(
        'Збережено не все: бракує картинок (2) і записів голосу (3). Перевірте інтернет і натисніть «Спробувати ще».',
      );
    });

    it('names only what is missing', () => {
      expect(shelterStatusText(check({ missingVoices: 41 }))).toBe(
        'Картинки є. Бракує записів голосу (41). Перевірте інтернет і натисніть «Спробувати ще».',
      );
      expect(shelterStatusText(check({ missingPictures: 2 }))).toBe(
        'Збережено не все: бракує картинок (2). Перевірте інтернет і натисніть «Спробувати ще».',
      );
    });

    it('shows that the device reads phrases without a voice file or recording', () => {
      const status = check({ unvoiced: 3 });
      expect(status).toEqual({ kind: 'device-voice', count: 3 });
      expect(shelterStatusText(status)).toBe(
        'Картинки збережено. Деякі фрази читатиме голос пристрою (3).',
      );
    });
  });
});
