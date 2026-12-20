import {
  bytesMatchImageType,
  isArasaacImageUrl,
  isHexColor,
  isOptionalHexColor,
} from './safe-values';
import { JPEG_SIGNATURE, PNG_SIGNATURE, WEBP_SIGNATURE } from './testing/image-fixtures';

describe('safe values', () => {
  it('accepts only hex colours', () => {
    expect(['#fff', '#FFFFFF', '#1f5c99', '#1f5c99aa'].every(isHexColor)).toBe(true);
    for (const bad of ['', 'red', '#ff', '#fffff', '#ggg', 'fff', '#fff ', 'url(x)', 3, null]) {
      expect(isHexColor(bad)).toBe(false);
    }
  });

  it('allows an absent or empty optional colour', () => {
    expect([undefined, '', '#fff'].every(isOptionalHexColor)).toBe(true);
    expect(isOptionalHexColor(null)).toBe(false);
    expect(isOptionalHexColor('red')).toBe(false);
  });

  it('accepts ARASAAC https URLs on the exact hosts only', () => {
    expect(isArasaacImageUrl('https://static.arasaac.org/a.png')).toBe(true);
    expect(isArasaacImageUrl('https://api.arasaac.org/v1/x')).toBe(true);
    expect(isArasaacImageUrl('https://static.arasaac.org@evil.test/a.png')).toBe(false);
    expect(isArasaacImageUrl('https://static.arasaac.org:444/a.png')).toBe(false);
    expect(isArasaacImageUrl('http://static.arasaac.org/a.png')).toBe(false);
    expect(isArasaacImageUrl('not a url')).toBe(false);
  });

  it('recognises image signatures and nothing else', () => {
    const jpeg = Uint8Array.from(JPEG_SIGNATURE);
    const png = Uint8Array.from(PNG_SIGNATURE);
    const webp = Uint8Array.from(WEBP_SIGNATURE);
    expect(bytesMatchImageType('image/jpeg', jpeg)).toBe(true);
    expect(bytesMatchImageType('image/png', png)).toBe(true);
    expect(bytesMatchImageType('image/webp', webp)).toBe(true);
    expect(bytesMatchImageType('image/png', jpeg)).toBe(false);
    expect(bytesMatchImageType('image/jpeg', webp)).toBe(false);
    expect(bytesMatchImageType('image/webp', png)).toBe(false);
    expect(bytesMatchImageType('image/jpeg', new Uint8Array([0xff, 0xd8]))).toBe(false);
    expect(bytesMatchImageType('image/svg+xml', new TextEncoder().encode('<svg'))).toBe(false);
  });
});
