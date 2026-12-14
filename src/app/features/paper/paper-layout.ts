import type { PaperOptions } from './paper-options';

export interface Line {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

interface Dot {
  x: number;
  y: number;
}

/** Start each guide at the baseline and clip both ends to this writing band. */
function slants(lines: Line[], left: number, right: number, top: number, o: PaperOptions) {
  const slope = Math.tan((o.angle * Math.PI) / 180);
  const run = o.row / slope;
  // Include guides that enter through the left edge or leave through the right edge.
  const first = left - Math.floor(run / o.slantSpacing) * o.slantSpacing;
  for (let x = first; x < right; x += o.slantSpacing) {
    const x1 = Math.max(left, x);
    const x2 = Math.min(right, x + run);
    // tan(45°) can leave a rounding-sized segment at the top-left corner.
    if (x2 - x1 < 1e-9) continue;
    lines.push({
      x1,
      y1: top + o.row - (x1 - x) * slope,
      x2,
      y2: top + (x + run - x2) * slope,
    });
  }
}

/** One physical sheet. All coordinates, including the SVG viewBox, are in millimetres. */
export function paperLayout(o: PaperOptions) {
  const short = o.size === 'A4' ? 210 : 148;
  const long = o.size === 'A4' ? 297 : 210;
  const [width, height] = o.orientation === 'portrait' ? [short, long] : [long, short];
  const header = o.header ? 14 : 0;
  const availableWidth = width - 2 * o.margin;
  const availableHeight = height - 2 * o.margin - header;
  const main: Line[] = [];
  const bold: Line[] = [];
  const guides: Line[] = [];
  const dashed: Line[] = [];
  const dots: Dot[] = [];

  let top: number;
  let bottom: number;
  if (o.kind === 'grid' || o.kind === 'dots') {
    const columns = Math.floor(availableWidth / o.cell);
    const rows = Math.floor(availableHeight / o.cell);
    const left = (width - columns * o.cell) / 2;
    top = (height + header - rows * o.cell) / 2;
    bottom = top + rows * o.cell;
    const weight = (i: number) => (o.boldGrid && i % o.every === 0 ? bold : main);
    for (let i = 0; i <= columns; i++) {
      const x = left + i * o.cell;
      if (o.kind === 'dots') {
        for (let j = 0; j <= rows; j++) dots.push({ x, y: top + j * o.cell });
      } else {
        weight(i).push({ x1: x, y1: top, x2: x, y2: bottom });
      }
    }
    if (o.kind === 'grid') {
      for (let j = 0; j <= rows; j++) {
        const y = top + j * o.cell;
        weight(j).push({ x1: left, y1: y, x2: width - left, y2: y });
      }
    }
  } else {
    const right = width - o.margin;
    const horizontal = (y: number): Line => ({ x1: o.margin, y1: y, x2: right, y2: y });
    if (o.kind === 'ruled') {
      const rows = Math.floor(availableHeight / o.spacing);
      top = (height + header - rows * o.spacing) / 2;
      bottom = top + rows * o.spacing;
      for (let i = 0; i <= rows; i++) main.push(horizontal(top + i * o.spacing));
    } else {
      // Reserve space for the outer helpers too. There is no gap after the last row.
      const extra = o.helpers ? Math.min(o.row / 2, o.gap / 3) : 0;
      const pitch = o.row + o.gap;
      const rows = Math.floor((availableHeight - 2 * extra + o.gap) / pitch);
      const used = rows * pitch - o.gap + 2 * extra;
      top = (height + header - used) / 2;
      bottom = top + used;
      for (let i = 0; i < rows; i++) {
        const y = top + extra + i * pitch;
        main.push(horizontal(y), horizontal(y + o.row));
        if (o.middle || o.kind === 'triple') dashed.push(horizontal(y + o.row / 2));
        if (o.helpers) guides.push(horizontal(y - extra), horizontal(y + o.row + extra));
        if (o.kind === 'slanted') slants(guides, o.margin, right, y, o);
      }
    }
  }

  return { width, height, top, bottom, main, bold, guides, dashed, dots };
}
