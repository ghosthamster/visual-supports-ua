/**
 * «Числові фігури»: plates with holes for the numbers 1–10, plus the comparison signs
 * (crocodile «більше/менше» and «дорівнює»). The defaults describe the teacher's own 3D-printed
 * set: colours sampled from a photo of it, and how many of each piece she owns.
 */

export const NUMBER_SHAPE_VALUES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;
export type NumberShapeValue = (typeof NUMBER_SHAPE_VALUES)[number];

export const NUMBER_SHAPE_SIGNS = ['lt', 'eq', 'gt'] as const;
export type NumberShapeSign = (typeof NUMBER_SHAPE_SIGNS)[number];

export const NUMBER_SHAPE_SIGN_TEXT: Record<NumberShapeSign, string> = {
  lt: '<',
  eq: '=',
  gt: '>',
};
export const NUMBER_SHAPE_SIGN_NAMES: Record<NumberShapeSign, string> = {
  lt: 'менше',
  eq: 'дорівнює',
  gt: 'більше',
};

export const MAX_NUMBER_SHAPE_COUNT = 50;
export const MAX_NUMBER_SHAPE_SIGN_COUNT = 20;
export const MIN_NUMBER_SHAPE_UNIT_MM = 10;
export const MAX_NUMBER_SHAPE_UNIT_MM = 40;

export interface NumberShapeSettings {
  /** `colors[n - 1]`: the colour of piece n, as `#rrggbb`. */
  colors: string[];
  /** `counts[n - 1]`: how many pieces of n the teacher owns. */
  counts: number[];
  /** How many of each sign piece the teacher owns. */
  signs: Record<NumberShapeSign, number>;
  /** Side of one square of a piece in millimetres; prints the cut-outs at the real size. */
  unitMm: number;
}

/** Colours of the teacher's set, sampled from her photo and brightened a little for screens. */
export const DEFAULT_NUMBER_SHAPE_COLORS: readonly string[] = [
  '#f68e0a', // 1 orange
  '#78acdc', // 2 light blue
  '#f9c11a', // 3 yellow
  '#a6dcc8', // 4 mint
  '#d7192f', // 5 red
  '#12bdea', // 6 turquoise
  '#ee7480', // 7 pink
  '#13995f', // 8 green
  '#6366c4', // 9 violet
  '#0f3d9e', // 10 dark blue
];

export const NUMBER_SHAPE_COLOR_NAMES: readonly string[] = [
  'помаранчевий',
  'блакитний',
  'жовтий',
  'м’ятний',
  'червоний',
  'бірюзовий',
  'рожевий',
  'зелений',
  'фіолетовий',
  'синій',
];

export const DEFAULT_NUMBER_SHAPE_COUNTS: readonly number[] = [10, 4, 4, 4, 4, 3, 2, 2, 2, 2];

/** Classroom number plates commonly use 2 cm squares (the 10-plate is 10 × 4 cm). */
export const DEFAULT_NUMBER_SHAPE_UNIT_MM = 20;

/** Colours of the crocodile sign pieces in the teacher's set. */
export const NUMBER_SHAPE_SIGN_COLORS = {
  body: '#2dbe55',
  mouth: '#d8312b',
  teeth: '#ffffff',
  eye: '#ffffff',
  pupil: '#1d1d1d',
} as const;

export function defaultNumberShapeSettings(): NumberShapeSettings {
  return {
    colors: [...DEFAULT_NUMBER_SHAPE_COLORS],
    counts: [...DEFAULT_NUMBER_SHAPE_COUNTS],
    signs: { lt: 1, eq: 1, gt: 1 },
    unitMm: DEFAULT_NUMBER_SHAPE_UNIT_MM,
  };
}

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

function clampCount(value: unknown, fallback: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(0, Math.round(value)));
}

/** Repairs stored or imported settings: anything missing or invalid takes its default. */
export function normalizeNumberShapeSettings(raw: unknown): NumberShapeSettings {
  const defaults = defaultNumberShapeSettings();
  if (typeof raw !== 'object' || raw === null) return defaults;
  const value = raw as Partial<Record<keyof NumberShapeSettings, unknown>>;
  const colors = Array.isArray(value.colors) ? value.colors : [];
  const counts = Array.isArray(value.counts) ? value.counts : [];
  const signs =
    typeof value.signs === 'object' && value.signs !== null
      ? (value.signs as Partial<Record<NumberShapeSign, unknown>>)
      : {};
  const unit = value.unitMm;
  return {
    colors: defaults.colors.map((fallback, i) => {
      const color = colors[i];
      return typeof color === 'string' && HEX_COLOR.test(color) ? color.toLowerCase() : fallback;
    }),
    counts: defaults.counts.map((fallback, i) =>
      clampCount(counts[i], fallback, MAX_NUMBER_SHAPE_COUNT),
    ),
    signs: {
      lt: clampCount(signs.lt, defaults.signs.lt, MAX_NUMBER_SHAPE_SIGN_COUNT),
      eq: clampCount(signs.eq, defaults.signs.eq, MAX_NUMBER_SHAPE_SIGN_COUNT),
      gt: clampCount(signs.gt, defaults.signs.gt, MAX_NUMBER_SHAPE_SIGN_COUNT),
    },
    unitMm:
      typeof unit === 'number' && Number.isFinite(unit)
        ? Math.min(
            MAX_NUMBER_SHAPE_UNIT_MM,
            Math.max(MIN_NUMBER_SHAPE_UNIT_MM, Math.round(unit * 2) / 2),
          )
        : defaults.unitMm,
  };
}

export function isNumberShapeValue(value: number): value is NumberShapeValue {
  return Number.isInteger(value) && value >= 1 && value <= 10;
}

export type NumberShapeOrientation = 'vertical' | 'horizontal';

export interface NumberShapeCell {
  /** Column and row of the square, in units, from the top-left of the piece. */
  x: number;
  y: number;
}

export interface NumberShapeGeometry {
  /** Size of the piece in units (one unit = one square with one hole). */
  width: number;
  height: number;
  cells: NumberShapeCell[];
  /** Corners of the outline, clockwise from the top-left, in units. */
  outline: [number, number][];
}

/**
 * The squares of piece n. Upright (`vertical`), a piece is two squares wide and holes fill it in
 * pairs from the bottom; an odd number puts its last hole on top at the left, as on classroom number
 * plates. `horizontal` is the upright piece turned a quarter clockwise: two squares tall, with the
 * odd hole at the right end of the top row.
 */
export function numberShapeGeometry(
  value: NumberShapeValue,
  orientation: NumberShapeOrientation = 'vertical',
): NumberShapeGeometry {
  const pairs = Math.floor(value / 2);
  const odd = value % 2 === 1;
  const height = pairs + (odd ? 1 : 0);
  const width = value === 1 ? 1 : 2;
  const cells: NumberShapeCell[] = [];
  if (odd) cells.push({ x: 0, y: 0 });
  for (let row = odd ? 1 : 0; row < height; row++) {
    cells.push({ x: 0, y: row }, { x: 1, y: row });
  }
  let outline: [number, number][];
  if (value === 1) {
    outline = [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ];
  } else if (odd) {
    outline = [
      [0, 0],
      [1, 0],
      [1, 1],
      [2, 1],
      [2, height],
      [0, height],
    ];
  } else {
    outline = [
      [0, 0],
      [2, 0],
      [2, height],
      [0, height],
    ];
  }
  if (orientation === 'vertical') return { width, height, cells, outline };
  // Quarter turn clockwise: (x, y) → (height − y, x). The outline stays clockwise.
  return {
    width: height,
    height: width,
    cells: cells.map(({ x, y }) => ({ x: height - 1 - y, y: x })),
    outline: outline.map(([x, y]) => [height - y, x] as [number, number]),
  };
}

/**
 * An SVG path for a polygon with rounded corners (convex and concave alike). `radius` is capped
 * at half of the shorter neighbouring edge, so short edges never overlap.
 */
export function roundedPolygonPath(points: readonly [number, number][], radius: number): string {
  const n = points.length;
  const round = (v: number) => Math.round(v * 1000) / 1000;
  const parts: string[] = [];
  for (let i = 0; i < n; i++) {
    const [px, py] = points[(i - 1 + n) % n];
    const [cx, cy] = points[i];
    const [nx, ny] = points[(i + 1) % n];
    const inLen = Math.hypot(cx - px, cy - py);
    const outLen = Math.hypot(nx - cx, ny - cy);
    const r = Math.min(radius, inLen / 2, outLen / 2);
    const startX = cx - ((cx - px) / inLen) * r;
    const startY = cy - ((cy - py) / inLen) * r;
    const endX = cx + ((nx - cx) / outLen) * r;
    const endY = cy + ((ny - cy) / outLen) * r;
    parts.push(
      `${i === 0 ? 'M' : 'L'}${round(startX)} ${round(startY)}`,
      `Q${round(cx)} ${round(cy)} ${round(endX)} ${round(endY)}`,
    );
  }
  return `${parts.join(' ')} Z`;
}

/** Inner lines between neighbouring squares (the grooves moulded into real plates). */
export function numberShapeGrooves(
  geometry: NumberShapeGeometry,
): [number, number, number, number][] {
  const has = new Set(geometry.cells.map(({ x, y }) => `${x},${y}`));
  const lines: [number, number, number, number][] = [];
  for (const { x, y } of geometry.cells) {
    if (has.has(`${x + 1},${y}`)) lines.push([x + 1, y, x + 1, y + 1]);
    if (has.has(`${x},${y + 1}`)) lines.push([x, y + 1, x + 1, y + 1]);
  }
  return lines;
}

/** Black or white, whichever reads better on the piece colour. */
export function numberShapeInk(color: string): '#000000' | '#ffffff' {
  const hex = HEX_COLOR.test(color) ? color.slice(1) : 'ffffff';
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const luminance = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  return luminance > 0.4 ? '#000000' : '#ffffff';
}
