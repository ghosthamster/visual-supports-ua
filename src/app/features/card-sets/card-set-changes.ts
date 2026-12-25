import { APP_LOCAL_STORAGE_KEYS } from '../../core/app-storage';
import { storageErrorKind } from '../../core/storage-errors';
import {
  type CardSetItem,
  type CardSetPreset,
  createCardItemFromEntry,
  resolvePresetCards,
  resolveVocabularyEntry,
} from './card-sets.data';

export const CARD_SET_CHANGES_KEY = APP_LOCAL_STORAGE_KEYS.cardSetChanges;

/**
 * What the teacher changed in one ready set. Only the words are stored, so a set that gets new
 * words or pictures in a later version of the app shows them, with the teacher's changes on top.
 */
interface CardSetChanges {
  /** Words added from the dictionary, in their order. */
  readonly added: readonly string[];
  /** Words switched off for printing, added ones included. */
  readonly off: readonly string[];
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function words(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((word) => typeof word === 'string') : [];
}

function readAll(storage: Storage | null): Record<string, unknown> {
  try {
    const stored: unknown = JSON.parse(storage?.getItem(CARD_SET_CHANGES_KEY) ?? 'null');
    return isObject(stored) ? stored : {};
  } catch {
    // Blocked or damaged storage: the sets open as they are.
    return {};
  }
}

export function isChangedSet(cards: readonly CardSetItem[]): boolean {
  return cards.some((card) => card.isCustom || !card.enabled);
}

/** The cards of a ready set with the changes kept on this device. */
export function loadCardSet(preset: CardSetPreset, storage: Storage | null): CardSetItem[] {
  const cards = resolvePresetCards(preset);
  const stored = readAll(storage)[preset.id];
  if (!isObject(stored)) return cards;
  for (const word of words(stored['added'])) {
    if (cards.some((card) => card.word === word)) continue;
    const entry = resolveVocabularyEntry(word);
    const card = entry && createCardItemFromEntry(entry, true);
    if (card) cards.push(card);
  }
  const off = new Set(words(stored['off']));
  return cards.map((card) => (off.has(card.word) ? { ...card, enabled: false } : card));
}

const NOT_KEPT = 'Вони діють, доки відкрита ця сторінка: надрукуйте картки зараз.';

function notKept(error?: unknown): string {
  return storageErrorKind(error) === 'quota'
    ? `Зміни в наборі не збережено: у сховищі браузера закінчилося місце. ${NOT_KEPT}`
    : `Зміни в наборі не збережено: браузер не дозволяє зберігати дані. ${NOT_KEPT}`;
}

/**
 * Remembers the changes of one set; a set without any leaves nothing behind. Returns what to tell
 * the teacher when the browser did not keep them, else ''.
 */
export function saveCardSet(
  preset: CardSetPreset,
  cards: readonly CardSetItem[],
  storage: Storage | null,
): string {
  if (!storage) return isChangedSet(cards) ? notKept() : '';
  // Read again: another tab may have changed another set.
  const { [preset.id]: _old, ...others } = readAll(storage);
  void _old;
  const changes: CardSetChanges = {
    added: cards.filter((card) => card.isCustom).map((card) => card.word),
    off: cards.filter((card) => !card.enabled).map((card) => card.word),
  };
  const all = isChangedSet(cards) ? { ...others, [preset.id]: changes } : others;
  try {
    if (Object.keys(all).length) storage.setItem(CARD_SET_CHANGES_KEY, JSON.stringify(all));
    else storage.removeItem(CARD_SET_CHANGES_KEY);
    return '';
  } catch (error) {
    return notKept(error);
  }
}
