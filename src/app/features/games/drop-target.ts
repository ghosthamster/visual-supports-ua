/** Share of the smaller of the two boxes that must overlap before a drop counts without the pointer. */
export const DROP_OVERLAP = 0.25;

/**
 * Finds where a dragged card was dropped. The pointer decides first. A mouse user often grabs a
 * big card near its edge and lets go once the card visibly covers a target while the pointer
 * itself is still outside it, so the target the card overlaps most also counts.
 * Returns the target's `attribute` value, or null when the card was dropped elsewhere.
 */
export function dropTarget(
  doc: Document,
  card: Element | undefined,
  pointer: { clientX: number; clientY: number },
  attribute: string,
): number | null {
  // Test DOMs have no layout and may not implement hit-testing.
  const hits = doc.elementsFromPoint?.(pointer.clientX, pointer.clientY) ?? [];
  const hit = hits.find((el) => el.hasAttribute(attribute));
  if (hit) return Number(hit.getAttribute(attribute));
  if (!card) return null;
  const box = card.getBoundingClientRect();
  let best: { value: number; share: number } | null = null;
  for (const el of doc.querySelectorAll(`[${attribute}]`)) {
    const target = el.getBoundingClientRect();
    const width = Math.min(box.right, target.right) - Math.max(box.left, target.left);
    const height = Math.min(box.bottom, target.bottom) - Math.max(box.top, target.top);
    if (width <= 0 || height <= 0) continue;
    const smaller = Math.min(box.width * box.height, target.width * target.height);
    const share = smaller > 0 ? (width * height) / smaller : 0;
    if (share >= DROP_OVERLAP && (!best || share > best.share)) {
      best = { value: Number(el.getAttribute(attribute)), share };
    }
  }
  return best?.value ?? null;
}
