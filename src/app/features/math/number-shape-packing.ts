import {
  NUMBER_SHAPE_SIGNS,
  NUMBER_SHAPE_VALUES,
  numberShapeGeometry,
  type NumberShapeOrientation,
  type NumberShapeSettings,
  type NumberShapeSign,
  type NumberShapeValue,
} from '../../core/number-shapes';

interface Shape {
  value?: NumberShapeValue;
  sign?: NumberShapeSign;
  width: number;
  height: number;
}

export interface Cutout extends Shape {
  x: number;
  y: number;
  orientation: NumberShapeOrientation;
}

interface Shelf {
  x: number;
  y: number;
  height: number;
  page: Cutout[];
}

// Allow for the SVG cut stroke extending up to 0.8 mm beyond each edge.
const MARGIN = 9;
const GAP = 5;
const RIGHT = 210 - MARGIN;
const BOTTOM = 297 - MARGIN;

export function packCutouts({ counts, signs, unitMm }: NumberShapeSettings): Cutout[][] {
  const shapes: Shape[] = [];
  for (const value of NUMBER_SHAPE_VALUES) {
    const { width, height } = numberShapeGeometry(value);
    for (let i = 0; i < counts[value - 1]; i++) {
      shapes.push({ value, width: width * unitMm, height: height * unitMm });
    }
  }
  for (const sign of NUMBER_SHAPE_SIGNS) {
    for (let i = 0; i < signs[sign]; i++) {
      shapes.push({ sign, width: 2 * unitMm, height: 2 * unitMm });
    }
  }
  // Largest first. Try both orientations against every open shelf, preferring
  // a flush height. New shelves use the shorter height whenever it fits.
  shapes.sort((a, b) => b.width * b.height - a.width * a.height);
  const pages: Cutout[][] = [];
  const shelves: Shelf[] = [];
  for (const shape of shapes) {
    const variants: (Shape & { orientation: NumberShapeOrientation })[] = [
      { ...shape, orientation: 'vertical' as const },
      { ...shape, width: shape.height, height: shape.width, orientation: 'horizontal' as const },
    ]
      .filter((item) => item.width <= RIGHT - MARGIN)
      .sort((a, b) => a.height - b.height);
    let shelf: Shelf | undefined;
    let piece = variants[0];
    let waste = Infinity;
    for (const row of shelves) {
      for (const item of variants) {
        const slack = row.height - item.height;
        if (slack >= 0 && slack < waste && row.x + item.width <= RIGHT) {
          shelf = row;
          piece = item;
          waste = slack;
        }
      }
    }
    if (!shelf) {
      const last = shelves.at(-1);
      let y = last ? last.y + last.height + GAP : MARGIN;
      if (!last || y + piece.height > BOTTOM) {
        pages.push([]);
        y = MARGIN;
      }
      shelf = { x: MARGIN, y, height: piece.height, page: pages[pages.length - 1] };
      shelves.push(shelf);
    }
    shelf.page.push({ ...piece, x: shelf.x, y: shelf.y });
    shelf.x += piece.width + GAP;
  }
  return pages;
}
