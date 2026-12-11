import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Board } from '../../../core/models';
import { FirstThenBoard } from '../first-then-board/first-then-board';
import { PrintSheet } from './print-sheet';

@Component({
  imports: [PrintSheet, FirstThenBoard],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-print-sheet [attribution]="'ARASAAC'">
      <app-first-then-board [board]="board" mode="print" />
    </app-print-sheet>
  `,
})
class PrintNightHost {
  readonly board: Board = {
    id: 'print-night-1',
    type: 'firstThen',
    title: 'Друк у нічній темі',
    items: [
      { symbolId: 'sym:1', done: false, label: 'Умитися' },
      { symbolId: 'sym:2', done: false, label: 'Спати' },
    ],
    style: {
      symbolSize: 'M',
      labelPosition: 'below',
      letterCase: 'upper',
      fontFamily: "'Nunito', sans-serif",
      boardColor: '#ffffff',
      highContrast: false,
    },
    createdAt: 1,
    updatedAt: 1,
  };
}

describe('PrintSheet', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [PrintSheet, PrintNightHost],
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

  describe('under night theme', () => {
    let doc: Document;
    let nightStyleEl: HTMLStyleElement;

    beforeEach(() => {
      doc = TestBed.inject(DOCUMENT);
      doc.documentElement.setAttribute('data-theme', 'night');

      // Mirror the dark theme custom properties defined on html[data-theme='night'] in _themes.scss.
      nightStyleEl = doc.createElement('style');
      nightStyleEl.textContent = `
        [data-theme='night'] {
          --color-bg: #151a23;
          --color-surface: #1e2532;
          --color-surface-raised: #283243;
          --color-text: #edf1f7;
          --color-text-muted: #adb7c6;
          --color-card-bg: #202836;
          --color-card-border: #6c7e9a;
          --color-pictogram-bg: #eef2f6;
        }
      `;
      doc.head.appendChild(nightStyleEl);
    });

    afterEach(() => {
      doc.documentElement.removeAttribute('data-theme');
      nightStyleEl.remove();
    });

    it('forces white paper background, dark text, and 100% board tint for print under night theme', () => {
      const fixture = TestBed.createComponent(PrintNightHost);
      fixture.detectChanges();

      const host = fixture.nativeElement as HTMLElement;
      const sheet = host.querySelector('.sheet') as HTMLElement;
      const boardEl = host.querySelector('.first-then-board.mode-print') as HTMLElement;
      const cardEl = host.querySelector('.symbol-card.mode-print') as HTMLElement;

      expect(sheet).toBeTruthy();
      expect(boardEl).toBeTruthy();
      expect(cardEl).toBeTruthy();

      const sheetStyle = getComputedStyle(sheet);
      expect(sheetStyle.backgroundColor).toBe('rgb(255, 255, 255)');
      expect(sheetStyle.color).toBe('rgb(28, 36, 48)');
      expect(sheetStyle.getPropertyValue('--color-surface').trim()).toBe('#ffffff');
      expect(sheetStyle.getPropertyValue('--color-card-bg').trim()).toBe('#ffffff');
      expect(sheetStyle.getPropertyValue('--color-text').trim()).toBe('#1c2430');

      const boardStyle = getComputedStyle(boardEl);
      expect(boardStyle.getPropertyValue('--board-tint-strength').trim()).toBe('100%');
      expect(['rgb(255, 255, 255)', 'color(srgb 1 1 1)']).toContain(boardStyle.backgroundColor);
      expect(boardStyle.color).toBe('rgb(28, 36, 48)');

      const cardStyle = getComputedStyle(cardEl);
      expect(cardStyle.backgroundColor).toBe('rgb(255, 255, 255)');
      expect(cardStyle.color).toBe('rgb(28, 36, 48)');
    });
  });
});
