import { describe, expect, it } from 'vitest';
import { STEP_COLOR_SWATCHES } from './board-ui.types';
import {
  contrastRatio,
  parseCssColor,
  pickReadableTextColor,
  printSafeBoardColor,
  relativeLuminance,
} from './color-contrast';

describe('color-contrast helpers', () => {
  it('parses 3-, 4-, 6-, 8-digit hex and rgb()/rgba() colours including alpha', () => {
    expect(parseCssColor('#fff')).toEqual({ r: 255, g: 255, b: 255 });
    expect(parseCssColor('#000000')).toEqual({ r: 0, g: 0, b: 0 });
    expect(parseCssColor(' #2f6fb8 ')).toEqual({ r: 47, g: 111, b: 184 });
    expect(parseCssColor('#0000')).toEqual({ r: 0, g: 0, b: 0, a: 0 });
    expect(parseCssColor('#2f6fb8cc')).toEqual({ r: 47, g: 111, b: 184, a: 0.8 });
    expect(parseCssColor('#00000000')).toEqual({ r: 0, g: 0, b: 0, a: 0 });
    expect(parseCssColor('#000000ff')).toEqual({ r: 0, g: 0, b: 0, a: 1 });
    expect(parseCssColor('rgb(10, 20, 30)')).toEqual({ r: 10, g: 20, b: 30 });
    expect(parseCssColor('rgb(10 20 30 / 80%)')).toEqual({ r: 10, g: 20, b: 30, a: 0.8 });
    expect(parseCssColor('rgba(10, 20, 30, 0.25)')).toEqual({ r: 10, g: 20, b: 30, a: 0.25 });
    expect(parseCssColor('')).toBeNull();
    expect(parseCssColor('not-a-color')).toBeNull();
    expect(parseCssColor('rgb(300, 0, 0)')).toBeNull();
    expect(parseCssColor('rgba(10, 20, 30, 1.5)')).toBeNull();
  });

  it('computes WCAG relative luminance and contrast ratio (including alpha compositing)', () => {
    expect(relativeLuminance('#000000')).toBeCloseTo(0, 5);
    expect(relativeLuminance('#ffffff')).toBeCloseTo(1, 5);
    expect(relativeLuminance('#00000000')).toBeCloseTo(1, 5);
    expect(relativeLuminance('#000000ff')).toBeCloseTo(0, 5);
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 2);
    expect(contrastRatio('#ffffff', '#ffffff')).toBeCloseTo(1, 2);
    expect(contrastRatio('invalid', '#ffffff')).toBeNull();
  });

  it('picks readable black/white text colour by luminance including 8-digit hex alpha', () => {
    expect(pickReadableTextColor('#ffffff')).toBe('#000000');
    expect(pickReadableTextColor('#eef5fc')).toBe('#000000');
    expect(pickReadableTextColor('#ffea00')).toBe('#000000');
    expect(pickReadableTextColor('#d97b29')).toBe('#000000');
    expect(pickReadableTextColor('#000000')).toBe('#ffffff');
    expect(pickReadableTextColor('#000000ff')).toBe('#ffffff');
    expect(pickReadableTextColor('#00000000')).toBe('#000000');
    expect(pickReadableTextColor('#00000033')).toBe('#000000');
    expect(pickReadableTextColor('#2f6fb8')).toBe('#ffffff');
    expect(pickReadableTextColor('#7a4eb8')).toBe('#ffffff');
    expect(pickReadableTextColor('#4c5a6b')).toBe('#ffffff');
    expect(pickReadableTextColor('')).toBeNull();
  });

  it('guarantees WCAG AA (>= 4.5:1) text contrast for every built-in step swatch', () => {
    for (const swatch of STEP_COLOR_SWATCHES) {
      const fg = pickReadableTextColor(swatch.value);
      expect(fg).toBeTruthy();
      const ratio = contrastRatio(swatch.value, fg);
      expect(ratio).not.toBeNull();
      expect(ratio!).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('printSafeBoardColor', () => {
  it('keeps light colours and lightens dark ones so black text stays readable on white paper', () => {
    expect(printSafeBoardColor('#f5effb', '#ffffff')).toBe('#f5effb');
    const dark = printSafeBoardColor('#222a38', '#ffffff');
    expect(dark).not.toBe('#222a38');
    expect(contrastRatio('#1c2430', dark)).toBeGreaterThanOrEqual(7);
    expect(relativeLuminance(dark)).toBeGreaterThan(0.7);
    expect(contrastRatio('#000000', printSafeBoardColor('#000000', '#ffffff'))).toBeGreaterThanOrEqual(12);
  });

  it('falls back when the colour is empty or unparseable', () => {
    expect(printSafeBoardColor('', '#eef5fc')).toBe('#eef5fc');
    expect(printSafeBoardColor('rebeccapurple', '#eef5fc')).toBe('#eef5fc');
  });
});
