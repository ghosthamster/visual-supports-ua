import { describe, expect, it } from 'vitest';
import {
  contentKey,
  contentTime,
  type DatedItem,
  stamped,
  stampedAside,
  stampedOver,
  withSafeContentEdit,
} from './content-edit';

interface Item extends DatedItem {
  title: string;
  items: { done: boolean; label?: string }[];
  sound?: boolean;
}
const item: Item = {
  id: 'a',
  title: 'Ранок',
  items: [{ done: false }],
  createdAt: 1,
  updatedAt: 100,
};

describe('the time of the last content edit', () => {
  it('is updatedAt for a record that never heard of it', () => {
    expect(contentTime(item)).toBe(100);
  });

  it('stays when a write changes only progress, over any number of writes', () => {
    const ticked = stamped(item, { ...item, items: [{ done: true }] }, 200);
    const muted = stamped(ticked, { ...ticked, sound: false }, 300);
    expect(muted.updatedAt).toBe(300);
    expect(contentTime(muted)).toBe(100);
  });

  it('moves with an edit, also of an item with progress', () => {
    const ticked = stamped(item, { ...item, items: [{ done: true }] }, 200);
    const edited = stamped(ticked, { ...ticked, title: 'Вечір' }, 300);
    expect(contentTime(edited)).toBe(300);
    expect(edited).not.toHaveProperty('contentEdit');
  });

  it('takes a write that does not know of the field for an edit', () => {
    const ticked = stamped(item, { ...item, items: [{ done: true }] }, 200);
    // An older version of the app copies what it does not know and moves `updatedAt`.
    const edited: Item = { ...ticked, title: 'Вечір', updatedAt: 300 };
    expect(contentTime(edited)).toBe(300);
  });

  it('moves by the least step for a change made to many items at once', () => {
    const ticked = stamped(item, { ...item, items: [{ done: true }] }, 200);
    const swapped = stampedAside(ticked, { ...ticked, title: 'Інша' }, 201);
    expect([swapped.updatedAt, contentTime(swapped)]).toEqual([201, 101]);
  });

  it('stays as old as it was when a merge writes it over a later tick', () => {
    const edited: Item = { ...item, title: 'Вечір', updatedAt: 150 };
    const ticked = stamped(item, { ...item, items: [{ done: true }] }, 200);
    const merged = stampedOver(ticked, edited);
    expect([merged.title, merged.updatedAt, contentTime(merged)]).toEqual(['Вечір', 201, 150]);
    expect(withSafeContentEdit(merged)).toEqual(merged);
    expect(stampedOver(item, edited)).toBe(edited);
  });

  it('compares content whatever the order of the fields, and no caption is an empty one', () => {
    const { title, items, ...rest } = item;
    expect(contentKey({ items: [{ label: '', done: true }], ...rest, title })).toBe(
      contentKey({ ...item, items }),
    );
    expect(contentKey({ ...item, items: [{ done: false, label: 'я' }] })).not.toBe(
      contentKey(item),
    );
  });

  it.each([
    ['another revision', { at: 50, revision: 99 }],
    ['an edit after the last write', { at: 101, revision: 100 }],
    ['text', { at: '50', revision: 100 }],
    ['no object', 'x'],
  ])('drops an unsound one from a file: %s', (_name, contentEdit) => {
    expect(withSafeContentEdit({ ...item, contentEdit } as Item)).toEqual(item);
  });

  it('rebuilds a sound one from its known fields', () => {
    const contentEdit = { at: 50, revision: 100, extra: 'x' };
    expect(withSafeContentEdit({ ...item, contentEdit })).toEqual({
      ...item,
      contentEdit: { at: 50, revision: 100 },
    });
  });
});

it('hiding the pictures of a board is an edit', () => {
  expect(contentKey({ style: { wordsOnly: true } })).not.toBe(contentKey({ style: {} }));
  expect(contentKey({ style: { wordsOnly: undefined } })).toBe(contentKey({ style: {} }));
});
