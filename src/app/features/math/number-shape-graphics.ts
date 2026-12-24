import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import {
  NUMBER_SHAPE_SIGN_COLORS,
  NUMBER_SHAPE_SIGN_NAMES,
  numberShapeGeometry,
  numberShapeGrooves,
  roundedPolygonPath,
  type NumberShapeOrientation,
  type NumberShapeSign,
  type NumberShapeValue,
} from '../../core/number-shapes';

/** SVG user units per square of a piece. */
const U = 100;
/** Hole radius as a share of a square (real plates: holes about two thirds of the square). */
const HOLE_R = 0.31 * U;

/**
 * One number-shape plate. `unit` is the side of one square in `units` (mm on paper, px or rem on
 * screen), so a printed piece can match the real plates.
 */
@Component({
  selector: 'app-number-shape-piece',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg
      [attr.viewBox]="viewBox()"
      [style.width]="cssWidth()"
      [style.height]="cssHeight()"
      [attr.role]="decorative() ? null : 'img'"
      [attr.aria-label]="decorative() ? null : name() || 'Фігура ' + value()"
      [attr.aria-hidden]="decorative() ? 'true' : null"
      focusable="false"
    >
      <path
        [attr.d]="outline()"
        [attr.fill]="variant() === 'outline' ? 'none' : color()"
        [attr.stroke]="variant() === 'solid' ? 'rgb(0 0 0 / 22%)' : '#000000'"
        [attr.stroke-width]="strokeWidth()"
        [attr.stroke-dasharray]="variant() === 'outline' ? '14 10' : null"
        stroke-linejoin="round"
      />
      @if (variant() !== 'outline') {
        @for (line of grooves(); track $index) {
          <line
            [attr.x1]="line[0]"
            [attr.y1]="line[1]"
            [attr.x2]="line[2]"
            [attr.y2]="line[3]"
            stroke="rgb(0 0 0 / 16%)"
            stroke-width="3"
          />
        }
      }
      @for (hole of holes(); track $index) {
        <circle
          [attr.cx]="hole.cx"
          [attr.cy]="hole.cy"
          [attr.r]="holeR"
          [attr.fill]="variant() === 'outline' ? 'none' : '#ffffff'"
          [attr.stroke]="variant() === 'cut' ? '#000000' : 'rgb(0 0 0 / 22%)'"
          [attr.stroke-width]="variant() === 'cut' ? 2.5 : 3"
          [attr.stroke-dasharray]="variant() === 'cut' ? '8 7' : null"
        />
      }
      @if (label()) {
        <text
          [attr.x]="labelPos().x"
          [attr.y]="labelPos().y"
          text-anchor="middle"
          dominant-baseline="central"
          [attr.font-size]="value() === 10 ? 39 : 46"
          font-weight="800"
          fill="#142136"
        >
          {{ value() }}
        </text>
      }
    </svg>
  `,
  styles: `
    :host {
      display: inline-block;
      line-height: 0;
      vertical-align: bottom;
    }
    svg {
      display: block;
      overflow: visible;
      print-color-adjust: exact;
      -webkit-print-color-adjust: exact;
    }
    text {
      font-family: inherit;
    }
  `,
})
export class NumberShapePieceView {
  readonly value = input.required<NumberShapeValue>();
  readonly color = input('#cccccc');
  /** Side of one square, in `units`. */
  readonly unit = input(8);
  /** `cell`: the screen's CSS variable `--cell` holds the length of one unit. */
  readonly units = input<'mm' | 'px' | 'rem' | 'cell'>('mm');
  readonly orientation = input<NumberShapeOrientation>('vertical');
  /**
   * `solid`: a coloured plate. `cut`: coloured with a black cut line and dashed holes (cut-outs).
   * `outline`: a dashed empty outline, where a child places a real plate.
   */
  readonly variant = input<'solid' | 'cut' | 'outline'>('solid');
  /** Print the number inside a white hole so it stays legible on custom colours. */
  readonly label = input(false);
  /** Replaces «Фігура N» where the number is the answer the child looks for. */
  readonly name = input('');
  /** Hidden from screen readers when the number is said next to it. */
  readonly decorative = input(false);

  protected readonly holeR = HOLE_R;
  protected readonly geometry = computed(() =>
    numberShapeGeometry(this.value(), this.orientation()),
  );
  protected readonly viewBox = computed(() => {
    const { width, height } = this.geometry();
    return `0 0 ${width * U} ${height * U}`;
  });
  protected readonly cssWidth = computed(() => this.length(this.geometry().width));
  protected readonly cssHeight = computed(() => this.length(this.geometry().height));
  protected readonly outline = computed(() =>
    roundedPolygonPath(
      this.geometry().outline.map(([x, y]) => [x * U, y * U] as [number, number]),
      0.14 * U,
    ),
  );
  protected readonly strokeWidth = computed(() => (this.variant() === 'solid' ? 3 : 4));
  protected readonly grooves = computed(() =>
    numberShapeGrooves(this.geometry()).map((line) => line.map((v) => v * U)),
  );
  protected readonly holes = computed(() =>
    this.geometry().cells.map(({ x, y }) => ({ cx: (x + 0.5) * U, cy: (y + 0.5) * U })),
  );

  protected readonly labelPos = computed(() => {
    const { cx, cy } = this.holes()[this.value() - 1];
    return { x: cx, y: cy };
  });

  private length(squares: number): string {
    const size = squares * this.unit();
    return this.units() === 'cell' ? `calc(${size} * var(--cell))` : `${size}${this.units()}`;
  }
}

/**
 * The teacher's comparison sign pieces: a green crocodile whose open mouth faces the bigger
 * number (`gt`, `lt`), and two green bars with teeth for `eq`.
 */
@Component({
  selector: 'app-number-shape-sign',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg
      viewBox="0 0 100 100"
      [class.unfilled]="outlineOnly()"
      [style.width]="size() + units()"
      [style.height]="size() + units()"
      [attr.role]="decorative() ? null : 'img'"
      [attr.aria-label]="decorative() ? null : name()"
      [attr.aria-hidden]="decorative() ? 'true' : null"
      focusable="false"
    >
      @if (cut()) {
        <rect
          x="1"
          y="1"
          width="98"
          height="98"
          rx="10"
          fill="none"
          stroke="#000000"
          stroke-width="1.2"
        />
      }
      @if (sign() === 'eq') {
        <g>
          <rect x="8" y="20" width="84" height="18" rx="4" [attr.fill]="c.body" />
          <rect x="8" y="38" width="84" height="7" [attr.fill]="c.mouth" />
          <path [attr.d]="eqTeethTop" [attr.fill]="c.teeth" />
          <rect x="8" y="55" width="84" height="7" [attr.fill]="c.mouth" />
          <rect x="8" y="62" width="84" height="18" rx="4" [attr.fill]="c.body" />
          <path [attr.d]="eqTeethBottom" [attr.fill]="c.teeth" />
          <g transform="translate(80 17)">
            <circle r="9" [attr.fill]="c.eye" stroke="#1d1d1d" stroke-width="1.5" />
            <circle r="4.2" cx="1" [attr.fill]="c.pupil" />
          </g>
        </g>
      } @else {
        <g [attr.transform]="sign() === 'lt' ? 'translate(100 0) scale(-1 1)' : null">
          <g transform="translate(84 50)">
            <g transform="rotate(-27) scale(1 -1)">
              <rect x="-76" y="-10" width="82" height="12" rx="3" [attr.fill]="c.body" />
              <rect x="-74" y="2" width="76" height="6" [attr.fill]="c.mouth" />
              <path [attr.d]="armTeeth" [attr.fill]="c.teeth" />
            </g>
            <g transform="rotate(27)">
              <rect x="-76" y="-10" width="82" height="12" rx="3" [attr.fill]="c.body" />
              <rect x="-74" y="2" width="76" height="6" [attr.fill]="c.mouth" />
              <path [attr.d]="armTeeth" [attr.fill]="c.teeth" />
              <g transform="translate(-14 -15)">
                <circle r="9" [attr.fill]="c.eye" stroke="#1d1d1d" stroke-width="1.5" />
                <circle r="4.2" cx="-1.5" cy="1" [attr.fill]="c.pupil" />
              </g>
            </g>
          </g>
        </g>
      }
    </svg>
  `,
  styles: `
    :host {
      display: inline-block;
      line-height: 0;
      vertical-align: middle;
    }
    .unfilled g > :is(rect, path, circle) {
      fill: white;
      stroke: black;
      stroke-width: 0.8;
    }
    svg {
      display: block;
      print-color-adjust: exact;
      -webkit-print-color-adjust: exact;
    }
  `,
})
export class NumberShapeSignView {
  readonly sign = input.required<NumberShapeSign>();
  readonly size = input(14);
  readonly units = input<'mm' | 'px' | 'rem'>('mm');
  /** Square cut line around the sign (cut-out sheets). */
  readonly cut = input(false);
  readonly outlineOnly = input(false);
  readonly decorative = input(false);

  protected readonly c = NUMBER_SHAPE_SIGN_COLORS;
  protected readonly name = computed(() => `Знак «${NUMBER_SHAPE_SIGN_NAMES[this.sign()]}»`);
  /** Teeth along the inner edge of one crocodile jaw, pointing into the mouth. */
  protected readonly armTeeth = teeth(-72, 0, 2, 8, 9);
  protected readonly eqTeethTop = teeth(8, 92, 38, 45, 9);
  protected readonly eqTeethBottom = teeth(8, 92, 62, 55, 9);
}

/** White triangles with their base on `baseY`, tips at `tipY`, between `x0` and `x1`. */
function teeth(x0: number, x1: number, baseY: number, tipY: number, count: number): string {
  const step = (x1 - x0) / count;
  const parts: string[] = [];
  for (let i = 0; i < count; i++) {
    const left = x0 + i * step;
    parts.push(`M${left} ${baseY} L${left + step / 2} ${tipY} L${left + step} ${baseY} Z`);
  }
  return parts.join(' ');
}
