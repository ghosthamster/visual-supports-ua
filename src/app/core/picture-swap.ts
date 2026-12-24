/** One picture takes the place of another in an item («Замінити скрізь»). */
export interface PictureSwap {
  readonly from: string;
  readonly to: string;
  /**
   * The name of the old picture, when the new one has another name. A card without words of its own
   * shows the picture's name: it gets this word, so the child goes on seeing (and hearing) the same.
   */
  readonly word?: string;
}

/** `item` with the new picture, or the same object when it shows another one. */
export function swapPicture<T extends { symbolId: string | null }>(
  item: T,
  { from, to }: PictureSwap,
): T {
  return item.symbolId === from ? { ...item, symbolId: to } : item;
}
