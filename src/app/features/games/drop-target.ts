/** Share of the smaller of the two boxes that must overlap before a drop counts without the pointer. */
export const DROP_OVERLAP = 0.25;

export interface CardDrag {
  pointer: number;
  x: number;
  y: number;
  box: DOMRectReadOnly;
}

export function startCardDrag(event: PointerEvent): CardDrag {
  const card = event.currentTarget as HTMLElement;
  try {
    card.setPointerCapture(event.pointerId);
  } catch {
    // The pointer may already be gone; the drag then ends with its pointerup or pointercancel.
  }
  return {
    pointer: event.pointerId,
    x: event.clientX,
    y: event.clientY,
    box: card.getBoundingClientRect(),
  };
}

/**
 * Prefer the target under the pointer. When the card was grabbed near an edge, the pointer can
 * miss even though the card covers a target. In that case use the largest unambiguous overlap.
 */
export function dropTarget(
  doc: Document,
  drag: CardDrag,
  pointer: { clientX: number; clientY: number },
  attribute: 'data-bin' | 'data-slot',
): number | null {
  // Test DOMs have no layout and may not implement hit-testing.
  const hits = doc.elementsFromPoint?.(pointer.clientX, pointer.clientY) ?? [];
  const hit = hits.find((el) => el.hasAttribute(attribute));
  if (hit) return Number(hit.getAttribute(attribute));

  // Angular may not have rendered the latest transform yet, even at pointerup.
  const { box } = drag;
  const dx = pointer.clientX - drag.x;
  const dy = pointer.clientY - drag.y;
  let best: number | null = null;
  let largest = 0;
  for (const el of doc.querySelectorAll(`[${attribute}]`)) {
    const target = el.getBoundingClientRect();
    const width = Math.min(box.right + dx, target.right) - Math.max(box.left + dx, target.left);
    const height = Math.min(box.bottom + dy, target.bottom) - Math.max(box.top + dy, target.top);
    if (width <= 0 || height <= 0) continue;
    const smaller = Math.min(box.width * box.height, target.width * target.height);
    const area = width * height;
    if (area < smaller * DROP_OVERLAP || area < largest) continue;
    // A tie in the gap between two bins should not pick the first one in DOM order.
    best = area === largest ? null : Number(el.getAttribute(attribute));
    largest = area;
  }
  return best;
}
