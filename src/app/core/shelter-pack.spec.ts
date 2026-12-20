import {
  hasShelterPack,
  MAX_SHELTER_ID_LENGTH,
  normalizeShelterPack,
  shelterSlotId,
  withShelterSlot,
} from './shelter-pack';

describe('shelter pack', () => {
  describe('normalizeShelterPack', () => {
    it('keeps a valid pack as it is', () => {
      const pack = { boardId: 'b', talkBoardId: 't', scaleId: 's', storyIds: ['a', 'c'] };
      expect(normalizeShelterPack(pack)).toEqual(pack);
    });

    it('keeps ids that point at nothing: the slot just shows as empty', () => {
      expect(normalizeShelterPack({ boardId: 'deleted-long-ago' })).toEqual({
        boardId: 'deleted-long-ago',
      });
    });

    it.each([undefined, null, 'x', 7, true, [], [{ boardId: 'b' }], {}])(
      'drops %j without throwing',
      (raw) => {
        expect(normalizeShelterPack(raw)).toBeUndefined();
      },
    );

    it('drops fields of the wrong type and trims ids', () => {
      expect(
        normalizeShelterPack({
          boardId: 5,
          talkBoardId: '  t  ',
          scaleId: '',
          storyIds: 'not-a-list',
          extra: 'ignored',
        }),
      ).toEqual({ talkBoardId: 't' });
    });

    it('caps the length of an id and the number of stories', () => {
      const long = 'x'.repeat(MAX_SHELTER_ID_LENGTH + 1);
      expect(normalizeShelterPack({ boardId: long })).toBeUndefined();
      expect(normalizeShelterPack({ boardId: 'x'.repeat(MAX_SHELTER_ID_LENGTH) })).toEqual({
        boardId: 'x'.repeat(MAX_SHELTER_ID_LENGTH),
      });
      expect(normalizeShelterPack({ storyIds: ['a', 'b', 'c', 'd'] })).toEqual({
        storyIds: ['a', 'b'],
      });
    });

    it('keeps the position of a story: an empty first slot stays empty', () => {
      expect(normalizeShelterPack({ storyIds: ['', 'second'] })).toEqual({
        storyIds: ['', 'second'],
      });
      expect(normalizeShelterPack({ storyIds: ['first', 4, null] })).toEqual({
        storyIds: ['first'],
      });
      expect(normalizeShelterPack({ storyIds: ['', ''] })).toBeUndefined();
    });
  });

  describe('slots', () => {
    it('reads and writes each slot without touching the others', () => {
      let pack = withShelterSlot(undefined, 'board', 'b');
      pack = withShelterSlot(pack, 'story1', 's1');
      pack = withShelterSlot(pack, 'story0', 's0');
      expect(pack).toEqual({ boardId: 'b', storyIds: ['s0', 's1'] });
      expect(shelterSlotId(pack, 'board')).toBe('b');
      expect(shelterSlotId(pack, 'story1')).toBe('s1');
      expect(shelterSlotId(pack, 'talk')).toBeUndefined();
      pack = withShelterSlot(pack, 'story0', undefined);
      expect(pack).toEqual({ boardId: 'b', storyIds: ['', 's1'] });
      expect(shelterSlotId(pack, 'story0')).toBeUndefined();
    });

    it('is empty once its last slot is emptied', () => {
      const pack = withShelterSlot(undefined, 'scale', 'x');
      expect(hasShelterPack(pack)).toBe(true);
      expect(withShelterSlot(pack, 'scale', undefined)).toBeUndefined();
      expect(hasShelterPack(undefined)).toBe(false);
      expect(hasShelterPack({})).toBe(false);
    });
  });
});
