import { TestBed } from '@angular/core/testing';
import { ignoresPageSize } from './page-size';
import { PrintHint } from './print-hint';

describe('PrintHint', () => {
  const text = (inputs: Record<string, string>) => {
    const fixture = TestBed.createComponent(PrintHint);
    for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
    fixture.detectChanges();
    expect(fixture.nativeElement.classList).toContain('no-print');
    return fixture.nativeElement.textContent.replace(/\s+/g, ' ').trim();
  };

  it('names the paper, the scale and, where given, the orientation', () => {
    const rest = 'і масштаб 100 % («Фактичний розмір»). Вимкніть «Підігнати» й колонтитули.';
    expect(text({})).toBe(`У вікні друку виберіть формат A4 ${rest}`);
    expect(text({ paper: 'A3', orientation: 'landscape' })).toBe(
      `У вікні друку виберіть формат A3, альбомну орієнтацію ${rest}`,
    );
    expect(text({ orientation: 'portrait' })).toContain('A4, книжкову орієнтацію і масштаб');
  });

  it.each([
    ['Safari 17.0 to 18.1', 'Apple Computer, Inc.', [], true],
    [
      'Safari 18.2',
      'Apple Computer, Inc.',
      ['scrollbar-gutter', 'ruby-align', 'text-box-trim'],
      false,
    ],
    ['a Safari that lost one of them', 'Apple Computer, Inc.', ['ruby-align'], false],
    ['an old Chrome', 'Google Inc.', [], false],
    ['an old Firefox', '', [], false],
  ])('%s: warns only where the paper size is ignored', (_name, vendor, properties, warns) => {
    vi.spyOn(navigator, 'vendor', 'get').mockReturnValue(vendor);
    vi.stubGlobal('CSS', { supports: (name: string) => properties.includes(name) });
    try {
      expect(text({}).includes('Ця версія браузера може надрукувати')).toBe(warns);
    } finally {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    }
  });

  it('says nothing about the version where the browser cannot be asked', () => {
    vi.stubGlobal('CSS', undefined);
    expect(ignoresPageSize(window)).toBe(false);
    expect(ignoresPageSize(null)).toBe(false);
    vi.unstubAllGlobals();
  });
});
