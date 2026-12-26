import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { SymbolCard } from './symbol-card';

describe('SymbolCard', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [SymbolCard],
    }).compileComponents();
  });

  it('renders empty slot with "+" and emits pick on click', () => {
    const fixture = TestBed.createComponent(SymbolCard);
    const onPick = vi.fn();
    fixture.componentInstance.pick.subscribe(onPick);
    fixture.detectChanges();

    const btn = fixture.nativeElement.querySelector('button.symbol-card') as HTMLButtonElement;
    expect(btn).toBeTruthy();
    expect(btn.classList.contains('is-empty')).toBe(true);
    expect(btn.textContent).toContain('+');

    btn.click();
    expect(onPick).toHaveBeenCalledTimes(1);
  });

  it('renders picture, formatted label above/below/none, heading strip, and done state', () => {
    const fixture = TestBed.createComponent(SymbolCard);
    fixture.componentRef.setInput(
      'imageUrl',
      'https://static.arasaac.org/pictograms/2248/2248_500.png',
    );
    fixture.componentRef.setInput('label', 'Вода');
    fixture.componentRef.setInput('letterCase', 'upper');
    fixture.componentRef.setInput('labelPosition', 'below');
    fixture.componentRef.setInput('heading', 'Спочатку');
    fixture.componentRef.setInput('stepColor', '#d64545');
    fixture.componentRef.setInput('size', 'L');
    fixture.componentRef.setInput('done', true);
    fixture.componentRef.setInput('highContrast', true);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.classList.contains('size-l')).toBe(true);
    expect(host.classList.contains('high-contrast')).toBe(true);
    expect(host.querySelector('.card-heading')?.textContent?.trim()).toBe('СПОЧАТКУ');
    expect(host.querySelector('.card-label--below')?.textContent?.trim()).toBe('ВОДА');
    expect(host.querySelector('.done-overlay')).toBeTruthy();

    fixture.componentRef.setInput('labelPosition', 'above');
    fixture.componentRef.setInput('letterCase', 'lower');
    fixture.detectChanges();
    expect(host.querySelector('.card-label--above')?.textContent?.trim()).toBe('вода');
    expect(host.querySelector('.card-label--below')).toBeNull();

    fixture.componentRef.setInput('labelPosition', 'none');
    fixture.detectChanges();
    expect(host.querySelector('.card-label')).toBeNull();
  });

  it('emits activate in show mode and renders static div in print mode', () => {
    const fixture = TestBed.createComponent(SymbolCard);
    const onActivate = vi.fn();
    fixture.componentInstance.activate.subscribe(onActivate);
    fixture.componentRef.setInput(
      'imageUrl',
      'https://static.arasaac.org/pictograms/2248/2248_500.png',
    );
    fixture.componentRef.setInput('label', 'Вода');
    fixture.componentRef.setInput('mode', 'show');
    fixture.detectChanges();

    const btn = fixture.nativeElement.querySelector('button.symbol-card') as HTMLButtonElement;
    btn.click();
    expect(onActivate).toHaveBeenCalledTimes(1);

    fixture.componentRef.setInput('mode', 'print');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('button.symbol-card')).toBeNull();
    expect(fixture.nativeElement.querySelector('div.symbol-card--static')).toBeTruthy();
  });

  it('makes empty cards non-activatable in show mode and wraps pictograms in .pictogram-tile', () => {
    const fixture = TestBed.createComponent(SymbolCard);
    const onActivate = vi.fn();
    fixture.componentInstance.activate.subscribe(onActivate);
    fixture.componentRef.setInput('mode', 'show');
    fixture.componentRef.setInput('empty', true);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('button.symbol-card')).toBeNull();
    const staticEmpty = fixture.nativeElement.querySelector(
      'div.symbol-card--static.is-empty',
    ) as HTMLElement;
    expect(staticEmpty).toBeTruthy();
    staticEmpty.click();
    expect(onActivate).not.toHaveBeenCalled();

    fixture.componentRef.setInput('empty', false);
    fixture.componentRef.setInput('imageUrl', 'https://example.test/water.png');
    fixture.componentRef.setInput('highContrast', true);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.pictogram-tile img.card-image')).toBeTruthy();
    expect((fixture.nativeElement as HTMLElement).getAttribute('data-theme')).toBe('contrast');
  });

  it('computes readable on-colour for step headings and skips done animation under reduced motion', () => {
    const win = window;
    const originalMatchMedia = win.matchMedia;
    Object.defineProperty(win, 'matchMedia', {
      configurable: true,
      value: vi.fn().mockReturnValue({ matches: true }),
    });

    try {
      const fixture = TestBed.createComponent(SymbolCard);
      fixture.componentRef.setInput('imageUrl', 'https://example.test/water.png');
      fixture.componentRef.setInput('label', 'Вода');
      fixture.componentRef.setInput('heading', 'Спочатку');
      fixture.componentRef.setInput('stepColor', '#d97b29');
      fixture.componentRef.setInput('mode', 'show');
      fixture.componentRef.setInput('done', false);
      fixture.detectChanges();

      const btn = fixture.nativeElement.querySelector('button.symbol-card') as HTMLButtonElement;
      expect(btn.style.getPropertyValue('--step-on-color')).toBe('#000000');
      expect(btn.classList.contains('is-reduced-motion')).toBe(true);

      fixture.componentRef.setInput('stepColor', '#2f6fb8');
      fixture.componentRef.setInput('done', true);
      fixture.detectChanges();
      expect(btn.style.getPropertyValue('--step-on-color')).toBe('#ffffff');
      // Under prefers-reduced-motion: reduce, state changes instantaneously with no animating class.
      expect(btn.classList.contains('is-done')).toBe(true);
      expect(btn.classList.contains('is-animating-done')).toBe(false);
    } finally {
      Object.defineProperty(win, 'matchMedia', {
        configurable: true,
        value: originalMatchMedia,
      });
    }
  });

  it('shows the label without a broken picture, and asks for it again when online', () => {
    const fixture = TestBed.createComponent(SymbolCard);
    fixture.componentRef.setInput('imageUrl', 'https://static.arasaac.org/pictograms/1/1_500.png');
    fixture.componentRef.setInput('label', 'вода');
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    root.querySelector('img')!.dispatchEvent(new Event('error'));
    fixture.detectChanges();
    expect(root.querySelector('img')).toBeNull();
    expect(root.querySelector('.card-label')?.textContent?.toLowerCase()).toBe('вода');

    window.dispatchEvent(new Event('online'));
    fixture.detectChanges();
    expect(root.querySelector('img')).not.toBeNull();
  });

  const failed = (inputs: Record<string, unknown>) => {
    const fixture = TestBed.createComponent(SymbolCard);
    fixture.componentRef.setInput('imageUrl', 'https://static.arasaac.org/pictograms/1/1_500.png');
    fixture.componentRef.setInput('label', 'вода');
    fixture.componentRef.setInput('letterCase', 'asTyped');
    for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    root.querySelector('img')!.dispatchEvent(new Event('error'));
    fixture.detectChanges();
    return root;
  };

  it('says the word in place of a missing picture on a card without a label', () => {
    const root = failed({ labelPosition: 'none', interactive: false });
    expect(root.textContent?.trim()).toBe('вода');
  });

  it('prints the label alone, without an empty box over it', () => {
    const root = failed({ mode: 'print' });
    expect(root.querySelector('.pictogram-tile')).toBeNull();
    expect(root.querySelector('.is-label-only .card-label')?.textContent).toBe('вода');
  });

  it('a late error of the old picture does not hide the new one', () => {
    const fixture = TestBed.createComponent(SymbolCard);
    fixture.componentRef.setInput('imageUrl', 'https://static.arasaac.org/pictograms/1/1_500.png');
    fixture.componentRef.setInput('label', 'вода');
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    // The new picture is set, but not drawn yet.
    fixture.componentRef.setInput('imageUrl', 'https://static.arasaac.org/pictograms/2/2_500.png');
    root.querySelector('img')!.dispatchEvent(new Event('error'));
    fixture.detectChanges();
    expect(root.querySelector('img')?.src).toContain('/2_500.png');
  });
});

describe('SymbolCard tapped quickly', () => {
  it('counts a double tap in show mode once', () => {
    const fixture = TestBed.createComponent(SymbolCard);
    let activated = 0;
    fixture.componentInstance.activate.subscribe(() => activated++);
    fixture.componentRef.setInput('label', 'вода');
    fixture.componentRef.setInput('empty', false);
    fixture.componentRef.setInput('mode', 'show');
    fixture.detectChanges();
    const card = (fixture.nativeElement as HTMLElement).querySelector('button')!;
    for (const detail of [1, 2, 3]) card.dispatchEvent(new MouseEvent('click', { detail }));
    expect(activated).toBe(1);
  });
});

describe('SymbolCard of a board of words only', () => {
  const draw = (inputs: Record<string, unknown>) => {
    const fixture = TestBed.createComponent(SymbolCard);
    const all = {
      imageUrl: 'https://static.arasaac.org/pictograms/2248/2248_500.png',
      label: 'вода',
      wordsOnly: true,
      ...inputs,
    };
    for (const [name, value] of Object.entries(all)) fixture.componentRef.setInput(name, value);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };

  it('shows the word without the picture, wherever the label was', () => {
    for (const labelPosition of ['above', 'below', 'none']) {
      const root = draw({ labelPosition });
      expect(root.querySelector('img')).toBeNull();
      expect(root.querySelectorAll('.card-label')).toHaveLength(1);
      expect(root.querySelector('.card-label')?.textContent).toBe('ВОДА');
    }
  });

  it('keeps the picture of a card without any word, and an empty place', () => {
    expect(draw({ label: ' ' }).querySelector('img')).not.toBeNull();
    expect(draw({ empty: true, imageUrl: null }).querySelector('.empty-slot')).not.toBeNull();
  });

  it('has a place for the tick from the start, and shows it or «Скасовано» there', () => {
    expect(draw({ mode: 'show' }).querySelector('.word-mark')?.childElementCount).toBe(0);
    expect(draw({ mode: 'show', done: true }).querySelector('.word-mark svg')).not.toBeNull();
    const cancelled = draw({ mode: 'show', cancelled: true }).querySelector('.word-mark');
    expect(cancelled?.textContent?.trim()).toBe('СКАСОВАНО');
  });
});
