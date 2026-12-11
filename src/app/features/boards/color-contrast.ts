/**
 * Colour luminance and WCAG 2.x contrast helpers for board step headers and surfaces.
 */

export interface RgbColor {
  r: number;
  g: number;
  b: number;
  /** Optional alpha channel in `[0, 1]` when parsed from `#RGBA`, `#RRGGBBAA`, or `rgba(...)`. */
  a?: number;
}

function parseAlphaToken(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed.endsWith('%')) {
    const pct = Number(trimmed.slice(0, -1));
    if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
      return null;
    }
    return pct / 100;
  }
  const value = Number(trimmed);
  if (!Number.isFinite(value) || value < 0 || value > 1) {
    return null;
  }
  return value;
}

/**
 * Parses a hex (`#RGB`, `#RGBA`, `#RRGGBB`, `#RRGGBBAA`) or `rgb(r, g, b)` / `rgba(r, g, b, a)` string.
 * Returns `null` when the format is unsupported or out of range.
 */
export function parseCssColor(color: string | undefined | null): RgbColor | null {
  if (!color) {
    return null;
  }
  const trimmed = color.trim();
  if (!trimmed) {
    return null;
  }

  if (trimmed.startsWith('#')) {
    const hex = trimmed.slice(1);
    if (/^[0-9a-f]{3}$/i.test(hex)) {
      return {
        r: parseInt(hex[0] + hex[0], 16),
        g: parseInt(hex[1] + hex[1], 16),
        b: parseInt(hex[2] + hex[2], 16),
      };
    }
    if (/^[0-9a-f]{4}$/i.test(hex)) {
      return {
        r: parseInt(hex[0] + hex[0], 16),
        g: parseInt(hex[1] + hex[1], 16),
        b: parseInt(hex[2] + hex[2], 16),
        a: parseInt(hex[3] + hex[3], 16) / 255,
      };
    }
    if (/^[0-9a-f]{6}$/i.test(hex)) {
      return {
        r: parseInt(hex.slice(0, 2), 16),
        g: parseInt(hex.slice(2, 4), 16),
        b: parseInt(hex.slice(4, 6), 16),
      };
    }
    if (/^[0-9a-f]{8}$/i.test(hex)) {
      return {
        r: parseInt(hex.slice(0, 2), 16),
        g: parseInt(hex.slice(2, 4), 16),
        b: parseInt(hex.slice(4, 6), 16),
        a: parseInt(hex.slice(6, 8), 16) / 255,
      };
    }
    return null;
  }

  const rgbMatch =
    /^rgba?\(\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*[, ]\s*(\d{1,3})(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/i.exec(
      trimmed,
    );
  if (rgbMatch) {
    const r = Number(rgbMatch[1]);
    const g = Number(rgbMatch[2]);
    const b = Number(rgbMatch[3]);
    if (r <= 255 && g <= 255 && b <= 255) {
      if (rgbMatch[4] !== undefined) {
        const a = parseAlphaToken(rgbMatch[4]);
        if (a === null) {
          return null;
        }
        return { r, g, b, a };
      }
      return { r, g, b };
    }
  }

  return null;
}

function linearizeChannel(channel: number): number {
  const srgb = channel / 255;
  return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
}

/**
 * Computes WCAG 2.x relative luminance in `[0, 1]` for a CSS hex/rgb colour,
 * compositing translucent colours over `backdrop` (default white `#ffffff`).
 * Returns `null` if the colour cannot be parsed.
 */
export function relativeLuminance(
  color: string | undefined | null,
  backdrop: RgbColor = { r: 255, g: 255, b: 255 },
): number | null {
  const rgb = parseCssColor(color);
  if (!rgb) {
    return null;
  }
  const alpha = rgb.a ?? 1;
  const r = alpha < 1 ? rgb.r * alpha + backdrop.r * (1 - alpha) : rgb.r;
  const g = alpha < 1 ? rgb.g * alpha + backdrop.g * (1 - alpha) : rgb.g;
  const b = alpha < 1 ? rgb.b * alpha + backdrop.b * (1 - alpha) : rgb.b;

  return 0.2126 * linearizeChannel(r) + 0.7152 * linearizeChannel(g) + 0.0722 * linearizeChannel(b);
}

/**
 * Computes the WCAG contrast ratio (`>= 1`) between two CSS colours,
 * or `null` if either cannot be parsed.
 */
export function contrastRatio(
  colorA: string | undefined | null,
  colorB: string | undefined | null,
): number | null {
  const lumA = relativeLuminance(colorA);
  const lumB = relativeLuminance(colorB);
  if (lumA === null || lumB === null) {
    return null;
  }
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Returns whichever of `darkText` (`#000000`) or `lightText` (`#ffffff`) yields
 * the higher WCAG contrast ratio on `backgroundColor`.
 * Returns `null` when `backgroundColor` is empty or unparseable.
 */
export function pickReadableTextColor(
  backgroundColor: string | undefined | null,
  darkText = '#000000',
  lightText = '#ffffff',
): string | null {
  const bgLum = relativeLuminance(backgroundColor);
  if (bgLum === null) {
    return null;
  }
  const darkLum = relativeLuminance(darkText) ?? 0;
  const lightLum = relativeLuminance(lightText) ?? 1;

  const darkContrast = (Math.max(bgLum, darkLum) + 0.05) / (Math.min(bgLum, darkLum) + 0.05);
  const lightContrast = (Math.max(bgLum, lightLum) + 0.05) / (Math.min(bgLum, lightLum) + 0.05);

  return darkContrast >= lightContrast ? darkText : lightText;
}

/** Boards with canvas luminance below this are too dark for black text on white paper. */
const PRINT_MIN_CANVAS_LUMINANCE = 0.4;
/** Share of the original colour kept when a dark colour is lightened for print (rest is white). */
const PRINT_DARK_TINT_SHARE = 0.12;

function toHexChannel(value: number): string {
  return Math.round(Math.min(255, Math.max(0, value)))
    .toString(16)
    .padStart(2, '0');
}

/**
 * Returns a board canvas colour that is safe to print on white paper. Light colours pass through;
 * dark or unreadable-on-paper colours are lightened to a faint tint so black text and pictograms stay readable.
 * Falls back to `fallback` when `color` is empty or unparseable.
 */
export function printSafeBoardColor(color: string | undefined | null, fallback: string): string {
  const rgb = parseCssColor(color);
  const luminance = relativeLuminance(color);
  if (!rgb || luminance === null || !color) {
    return fallback;
  }
  if (luminance >= PRINT_MIN_CANVAS_LUMINANCE) {
    return color;
  }
  const alpha = rgb.a ?? 1;
  const keep = PRINT_DARK_TINT_SHARE * alpha;
  const mix = (channel: number) => channel * keep + 255 * (1 - keep);
  return `#${toHexChannel(mix(rgb.r))}${toHexChannel(mix(rgb.g))}${toHexChannel(mix(rgb.b))}`;
}
