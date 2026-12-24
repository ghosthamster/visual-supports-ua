import type { Board, BoardItem } from '../../core/models';
import { isCancelled } from '../../core/plan-change';
import { weekColumns } from '../../core/week';

/**
 * Cards have no id of their own, so after an edit the same step is found by what is on it. For every
 * card of `now`: its index in `before`, or undefined for a new one. In turn: cards that kept their
 * order, cards that were moved, a new caption under the same picture, a new picture of the same caption.
 */
export function sameSteps(
  before: readonly BoardItem[],
  now: readonly BoardItem[],
): (number | undefined)[] {
  const whole = ({ symbolId, label }: BoardItem) => JSON.stringify([symbolId, label ?? '']);
  const old = before.map(whole);
  const next = now.map(whole);
  const found: (number | undefined)[] = now.map(() => undefined);
  const taken = new Set<number>();
  const pair = (i: number, j: number) => {
    found[j] = i;
    taken.add(i);
  };

  // The longest common order: `common[i][j]` is its length for the cards from `i` and `j` on.
  const common = Array.from({ length: old.length + 1 }, () => Array(next.length + 1).fill(0));
  for (let i = old.length - 1; i >= 0; i--) {
    for (let j = next.length - 1; j >= 0; j--) {
      common[i][j] =
        old[i] === next[j]
          ? common[i + 1][j + 1] + 1
          : Math.max(common[i + 1][j], common[i][j + 1]);
    }
  }
  for (let i = 0, j = 0; i < old.length && j < next.length;) {
    if (old[i] === next[j]) pair(i++, j++);
    else if (common[i + 1][j] >= common[i][j + 1]) i++;
    else j++;
  }

  const rest = (key: (item: BoardItem) => string | null | undefined) =>
    now.forEach((item, j) => {
      const wanted = key(item);
      if (found[j] !== undefined || !wanted) return;
      const i = before.findIndex((other, at) => !taken.has(at) && key(other) === wanted);
      if (i >= 0) pair(i, j);
    });
  rest((item) => (item.symbolId ? whole(item) : null));
  rest((item) => item.symbolId);
  rest((item) => item.label?.trim());
  return found;
}

/** Where the card at `index` of the board the child saw is in a newer version of it, if it still is. */
export function findStep(shown: Board, index: number, now: Board): number | undefined {
  // Token places are all alike: only their number counts.
  if (shown.type === 'token') return index < now.items.length ? index : undefined;
  let from = { start: 0, items: shown.items };
  let to = { start: 0, items: now.items };
  if (shown.type === 'week') {
    // The same card on another day is another step.
    const columns = weekColumns(shown);
    const day = columns.findIndex(
      ({ start, items }) => index >= start && index < start + items.length,
    );
    const target = weekColumns(now)[day];
    if (!target) return undefined;
    from = columns[day];
    to = target;
  }
  const at = sameSteps(from.items, to.items).indexOf(index - from.start);
  // Nothing to tick: a step that lost its picture is an empty place, a cancelled one is off.
  return at >= 0 && to.items[at].symbolId && !isCancelled(to.items[at]) ? to.start + at : undefined;
}
