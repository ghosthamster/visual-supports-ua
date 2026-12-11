import { TestBed } from '@angular/core/testing';
import { PrintSheet } from './print-sheet';

describe('PrintSheet', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [PrintSheet],
    }).compileComponents();
  });

  it('renders crop marks and attribution footer', () => {
    const fixture = TestBed.createComponent(PrintSheet);
    fixture.componentRef.setInput('attribution', 'Тестова атрибуція ARASAAC');
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelectorAll('.crop-mark').length).toBe(4);
    expect(el.querySelector('.print-attribution')?.textContent).toContain(
      'Тестова атрибуція ARASAAC',
    );
  });
});
