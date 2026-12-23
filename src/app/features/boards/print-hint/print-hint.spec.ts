import { TestBed } from '@angular/core/testing';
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
});
