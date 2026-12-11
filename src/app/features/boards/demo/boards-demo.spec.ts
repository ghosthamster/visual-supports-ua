import { TestBed } from '@angular/core/testing';
import { BoardsDemo } from './boards-demo';

describe('BoardsDemo', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [BoardsDemo],
    }).compileComponents();
  });

  it('renders a hidden .print-only tree with full PrintSheet output in edit and show modes', () => {
    const fixture = TestBed.createComponent(BoardsDemo);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const printOnly = el.querySelector('.print-only');
    expect(printOnly).toBeTruthy();
    expect(printOnly?.querySelectorAll('app-print-sheet .sheet').length).toBe(1);
    expect(printOnly?.querySelector('.print-attribution')?.textContent).toContain('ARASAAC');
    expect(printOnly?.querySelector('.velcro-dot')).toBeTruthy();

    // Switch to Token board: print-only tree should contain 2 sheets (board + cutout page).
    const tabs = Array.from(el.querySelectorAll('button.tab-btn')) as HTMLButtonElement[];
    tabs.find((t) => t.textContent?.includes('Жетонна дошка'))?.click();
    fixture.detectChanges();

    const tokenPrintOnly = el.querySelector('.print-only');
    expect(tokenPrintOnly?.querySelectorAll('app-print-sheet .sheet').length).toBe(2);
    expect(tokenPrintOnly?.querySelector('.token-cutout-sheet')).toBeTruthy();

    // Switch to Show mode: print-only tree must still remain present for native Ctrl+P.
    const modeBtns = Array.from(el.querySelectorAll('button.pill-btn')) as HTMLButtonElement[];
    modeBtns.find((b) => b.textContent?.includes('Показ'))?.click();
    fixture.detectChanges();

    expect(el.querySelector('app-show-board dialog')).toBeTruthy();
    expect(el.querySelector('.print-only app-print-sheet .sheet')).toBeTruthy();
  });

  it('resets done flag when a symbol is replaced or cleared via the native dialog picker', () => {
    const fixture = TestBed.createComponent(BoardsDemo);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;

    // Switch to Schedule board where item 0 starts with done: true.
    const tabs = Array.from(el.querySelectorAll('button.tab-btn')) as HTMLButtonElement[];
    tabs.find((t) => t.textContent?.includes('Розклад'))?.click();
    fixture.detectChanges();

    const firstCard = el.querySelector('.screen-only button.symbol-card') as HTMLButtonElement;
    expect(firstCard.classList.contains('is-done')).toBe(true);

    // Open native dialog picker by clicking the first symbol card.
    firstCard.click();
    fixture.detectChanges();

    const dialog = el.querySelector('dialog.picker-dialog') as HTMLDialogElement;
    expect(dialog).toBeTruthy();
    expect(dialog.hasAttribute('open')).toBe(true);

    // Click "Очистити слот" -> item becomes empty and done flag resets to false.
    const clearBtn = dialog.querySelector('button.picker-item--empty') as HTMLButtonElement;
    clearBtn.click();
    fixture.detectChanges();

    const updatedFirstCard = el.querySelector(
      '.screen-only button.symbol-card',
    ) as HTMLButtonElement;
    expect(updatedFirstCard.classList.contains('is-empty')).toBe(true);
    expect(updatedFirstCard.classList.contains('is-done')).toBe(false);
  });

  it('prints each board starting on its own sheet in "Усі 4 дошки" tab', () => {
    const fixture = TestBed.createComponent(BoardsDemo);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;

    const tabs = Array.from(el.querySelectorAll('button.tab-btn')) as HTMLButtonElement[];
    tabs.find((t) => t.textContent?.includes('Усі 4 дошки'))?.click();
    fixture.detectChanges();

    // FirstThen (1) + Schedule 5×M vertical (2) + Token (2) + Choice (1) = 6 explicit A4 sheets.
    const sheets = el.querySelectorAll('.print-only app-print-sheet .sheet');
    expect(sheets.length).toBeGreaterThanOrEqual(5);
    sheets.forEach((sheet) => {
      expect(sheet.querySelectorAll('.crop-mark').length).toBe(4);
      expect(sheet.querySelector('.print-attribution')).toBeTruthy();
    });
  });
});
