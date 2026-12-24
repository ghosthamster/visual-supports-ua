import type { Board, BoardItem, SymbolRecord } from '../../core/models';
import { isCancelled } from '../../core/plan-change';
import { SEQUENCE_MIN_STEPS, type SequenceSource } from './rounds';

/** More cards than this do not fit a phone at a size a child can use. */
export const OWN_SEQUENCE_MAX_STEPS = 8;

/** Steps with something on them. Empty places of a new schedule and cancelled steps are not steps. */
function filledSteps(board: Board): BoardItem[] {
  return board.items.filter(
    (item) => (item.symbolId || item.label?.trim()) && !isCancelled(item),
  );
}

/** Tells cards that a child cannot tell apart: the same picture and the same caption. */
const look = (item: BoardItem) =>
  (item.symbolId ?? '') + '|' + (item.label?.trim().toLowerCase() ?? '');

export const ownStepCount = (board: Board) => filledSteps(board).length;

/** The teacher's schedules that can be played as a sequence, in the order given. */
export function playableSchedules(boards: readonly Board[]): Board[] {
  return boards.filter((board) => {
    if (board.type !== 'schedule') return false;
    const steps = filledSteps(board);
    return (
      steps.length >= SEQUENCE_MIN_STEPS &&
      steps.length <= OWN_SEQUENCE_MAX_STEPS &&
      // «Перші 3» deals only these, and three equal cards have no wrong order.
      new Set(steps.slice(0, SEQUENCE_MIN_STEPS).map(look)).size > 1
    );
  });
}

/** Library ids of the pictures these schedules need, each once. */
export function ownPictureIds(boards: readonly Board[]): string[] {
  return [
    ...new Set(
      boards.flatMap((board) => filledSteps(board).flatMap((item) => item.symbolId ?? [])),
    ),
  ];
}

/**
 * The schedule as a sequence, or null while a picture is still loading. A step whose picture is
 * missing is played as a card with its caption; without a caption too, the schedule is left out.
 * So is one whose cards look the same without their pictures: it has no wrong order.
 */
export function ownSequence(
  board: Board,
  records: ReadonlyMap<string, SymbolRecord | null>,
): SequenceSource | null {
  const cards: { label: string; symbol?: SymbolRecord; recordingId?: string }[] = [];
  for (const item of filledSteps(board)) {
    const record = item.symbolId ? records.get(item.symbolId) : null;
    if (record === undefined) return null;
    const label = item.label?.trim() || record?.labelUk;
    if (!label) return null;
    // A record without its picture, offline for one, would show as an empty card.
    cards.push({
      label,
      symbol: record?.imageBlob ? record : undefined,
      recordingId: item.recordingId,
    });
  }
  const steps = cards.map(({ label, symbol, recordingId }) => {
    const samePicture = cards.filter((card) => card.symbol?.id === symbol?.id);
    const equal = samePicture.filter((card) => card.label.toLowerCase() === label.toLowerCase());
    return {
      word: label,
      label,
      symbol,
      recordingId,
      // The order is strict, but two equal cards («Урок», «Перерва», «Урок») fit each other's places.
      group: equal.length > 1 ? (symbol?.id ?? '') + '|' + label.toLowerCase() : undefined,
      // Without its caption this card would be blank, or equal to another step's card.
      captioned: !symbol || samePicture.length > equal.length,
    };
  });
  const [first, ...others] = steps.slice(0, SEQUENCE_MIN_STEPS);
  if (first.group !== undefined && others.every(({ group }) => group === first.group)) return null;
  return { id: ownSequenceId(board.id), title: board.title, steps };
}

/** Apart from the ids of the built-in sequences. */
const ownSequenceId = (boardId: string) => 'own:' + boardId;
