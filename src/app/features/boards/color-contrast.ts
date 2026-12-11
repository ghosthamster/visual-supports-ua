/**
 * Colour luminance and WCAG 2.x contrast helpers for board step headers and surfaces.
 */

export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

/**
 * Parses a hex (`#RGB`, `#RRGGBB`, `#RRGGBBAA`) or `rgb(r, g, b)` / `rgb(r g b)` string.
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
    if (/^[0-9a-f]{6}$/i.test(hex) || /^[0-9a-f]{8}$/i.test(hex)) {
      return {
        r: parseInt(hex.slice(0, 2), 16),
        g: parseInt(hex.slice(2, 4), 16),
        b: parseInt(hex.slice(4, 6), 16),
      };
    }
    return null;
  }

  const rgbMatch = /^rgba?\(\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*[, ]\s*(\d{1,3})(?:\s*[,/]\s*[\d.%]+)?\s*\)$/i.exec(
    trimmed,
  );
  if (rgbMatch) {
    const r = Number(rgbMatch[1]);
    const g = Number(rgbMatch[2]);
    const b = Number(rgbMatch[3]);
    if (r <= 255 && g <= 255 && b <= 255) {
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
 * or `null` if the colour cannot be parsed.
 */
export function relativeLuminance(color: string | undefined | null): number | null {
  const rgb = parseCssColor(color);
  if (!rgb) {
    return null;
  }
  return (
    0.2126 * linearizeChannel(rgb.r) +
    0.7152 * linearizeChannel(rgb.g) +
    0.0722 * linearizeChannel(rgb.b)
  );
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
