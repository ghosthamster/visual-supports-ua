/**
 * «Зміна плану» in a schedule or a day of a week. A cancelled step stays in its place, marked, so the
 * child sees what has changed; the step that takes its place stands right after it.
 */
import type { BoardItem } from './models';

/** The one word for a cancelled step. «Не сьогодні» would be wrong for another day of a week. */
export const CANCELLED_WORD = 'Скасовано';

export const MIN_SCHEDULE_CARDS = 3;
export const MAX_SCHEDULE_CARDS = 10;

/** An empty place is no step, so nothing there can be cancelled. */
export function isCancelled(item: BoardItem | undefined): boolean {
  return !!item?.cancelled && !!item.symbolId;
}

/** The number of each step to do; null for a cancelled one and for an empty place. */
export function stepNumbers(items: readonly BoardItem[]): (number | null)[] {
  let last = 0;
  return items.map((item) => (item.symbolId && !isCancelled(item) ? ++last : null));
}

/** Whether the step stands in for the cancelled one right before it. */
export function isReplacement(items: readonly BoardItem[], index: number): boolean {
  return !!items[index]?.replaces && isCancelled(items[index - 1]);
}

export function hasPlanChange(items: readonly BoardItem[]): boolean {
  return items.some(isCancelled);
}

/** The name of a cancelled card, in the order in which the eye reads the word and the caption. */
export function cancelledText(label: string, captionFirst: boolean): string {
  const word = CANCELLED_WORD.toLowerCase();
  return captionFirst ? `${label}, ${word}` : `${word}: ${label}`;
}

export function insteadText(old: string, next: string): string {
  return `Замість «${old}» буде «${next}»`;
}

function without(item: BoardItem, ...keys: ('cancelled' | 'replaces')[]): BoardItem {
  if (!keys.some((key) => key in item)) return item;
  const copy = { ...item };
  for (const key of keys) delete copy[key];
  return copy;
}

/** Drops marks that mean nothing any more: of an emptied card, or of a pair that was taken apart. */
export function tidyPlan(items: readonly BoardItem[]): BoardItem[] {
  const tidy = items.map((item) => (isCancelled(item) ? item : without(item, 'cancelled')));
  return tidy.map((item, i) => (isReplacement(tidy, i) ? item : without(item, 'replaces')));
}

/** The place after the step and everything that stands in for it. */
function endOf(items: readonly BoardItem[], index: number): number {
  let end = index + 1;
  while (isReplacement(items, end)) end++;
  return end;
}

/** A cancelled step and its replacement move together: [start, end). */
export function stepBlock(items: readonly BoardItem[], index: number): [number, number] {
  let start = index;
  while (isReplacement(items, start)) start--;
  return [start, endOf(items, index)];
}

/** Moves the block of the step over the next one; undefined at the end of the list. */
export function moveStep(
  items: readonly BoardItem[],
  index: number,
  direction: number,
): { items: BoardItem[]; index: number } | undefined {
  const [start, end] = stepBlock(items, index);
  const other = direction < 0 ? start - 1 : end;
  if (!items[other]) return undefined;
  const [from, to] = stepBlock(items, other);
  const block = items.slice(start, end);
  const passed = items.slice(from, to);
  const moved =
    direction < 0
      ? [...items.slice(0, from), ...block, ...passed, ...items.slice(end)]
      : [...items.slice(0, start), ...passed, ...block, ...items.slice(to)];
  return { items: moved, index: index + Math.sign(direction) * passed.length };
}

export function cancelStep(items: readonly BoardItem[], index: number): BoardItem[] {
  return items.map((item, i) => (i === index ? { ...item, cancelled: true, done: false } : item));
}

function padded(items: BoardItem[], min: number): BoardItem[] {
  while (items.length < min) items.push({ symbolId: null, done: false });
  return items;
}

/** The step is back in the plan; what stood in for it leaves. */
export function restoreStep(items: readonly BoardItem[], index: number, min = 0): BoardItem[] {
  const end = endOf(items, index);
  const kept = items.filter((_, i) => i <= index || i >= end);
  kept[index] = without(kept[index], 'cancelled');
  return padded(kept, min);
}

/**
 * Takes the card out for good. What stood in for it is then an ordinary step: a cancelled card just
 * before must not take it over. When a replacement leaves, the next one stands in for the same step.
 */
export function removeStep(items: readonly BoardItem[], index: number): BoardItem[] {
  const own = isReplacement(items, index);
  return items.flatMap((item, i) =>
    i === index ? [] : [i === index + 1 && !own ? without(item, 'replaces') : item],
  );
}

/** Puts a new step after this one (and its replacement), or in its stead. */
export function placeStep(
  items: readonly BoardItem[],
  index: number,
  step: BoardItem,
  instead: boolean,
): { items: BoardItem[]; index: number } {
  const at = endOf(items, index);
  const next = instead ? cancelStep(items, index) : [...items];
  next.splice(at, 0, instead ? { ...step, replaces: true } : step);
  return { items: next, index: at };
}

/** Cancelled steps return, replacements leave. Ticks stay. */
export function usualPlan(items: readonly BoardItem[], min = 0): BoardItem[] {
  return padded(
    items
      .filter((_, i) => !isReplacement(items, i))
      .map((item) => without(item, 'cancelled', 'replaces')),
    min,
  );
}
