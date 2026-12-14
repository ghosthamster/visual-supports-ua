import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { defaultNumberShapeSettings, type NumberShapeSettings } from '../../core/number-shapes';
import { NumberShapeSettingsService } from '../../core/services/number-shape-settings.service';
import { button, enter } from '../library/test-controls';
import { NumberShapePanel } from './number-shape-panel';

describe('NumberShapePanel', () => {
  let fixture: ComponentFixture<NumberShapePanel>;
  let root: HTMLElement;
  const settings = signal(defaultNumberShapeSettings());
  const save = vi.fn(async (value: NumberShapeSettings) => settings.set(structuredClone(value)));

  beforeEach(async () => {
    settings.set(defaultNumberShapeSettings());
    save.mockClear();
    TestBed.configureTestingModule({
      providers: [
        { provide: NumberShapeSettingsService, useValue: { settings, loaded: signal(true), save } },
      ],
    });
    fixture = TestBed.createComponent(NumberShapePanel);
    root = fixture.nativeElement;
    await fixture.whenStable();
  });

  it('previews colour edits without mutating the stored set and resets one or all', async () => {
    enter(root, '[aria-label="Колір фігури 1"]', '#123456');
    enter(root, '[aria-label="Колір фігури 2"]', '#987654');
    await fixture.whenStable();
    expect(root.querySelector('app-number-shape-piece path')?.getAttribute('fill')).toBe('#123456');
    expect(settings()).toEqual(defaultNumberShapeSettings());
    root.querySelector<HTMLButtonElement>('[aria-label="Скинути колір фігури 1"]')!.click();
    await fixture.whenStable();
    expect(root.querySelector<HTMLInputElement>('[aria-label="Колір фігури 1"]')!.value).toBe(
      settings().colors[0],
    );
    expect(root.querySelector<HTMLInputElement>('[aria-label="Колір фігури 2"]')!.value).toBe(
      '#987654',
    );
    button(root, 'Скинути кольори').click();
    await fixture.whenStable();
    expect(root.querySelector<HTMLInputElement>('[aria-label="Колір фігури 2"]')!.value).toBe(
      settings().colors[1],
    );
  });

  it('saves counts, signs, colours and square size together and prevents invalid counts', async () => {
    enter(root, '[aria-label="Колір фігури 7"]', '#223344');
    enter(root, '[aria-label="Кількість фігур 7"]', '51');
    expect(root.querySelector('form')!.checkValidity()).toBe(false);
    enter(root, '[aria-label="Кількість фігур 7"]', '0');
    enter(root, '.signs label:last-child input', '3');
    enter(root, '[name=unit]', '17.5');
    button(root, 'Зберегти набір').click();
    await fixture.whenStable();
    expect(save).toHaveBeenCalledOnce();
    expect(settings().colors[6]).toBe('#223344');
    expect(settings().counts[6]).toBe(0);
    expect(settings().signs.gt).toBe(3);
    expect(settings().unitMm).toBe(17.5);
    expect(root.textContent).toContain('Набір збережено.');
  });

  it('retains the draft on a storage error', async () => {
    save.mockRejectedValueOnce(new Error());
    enter(root, '[aria-label="Кількість фігур 1"]', '8');
    button(root, 'Зберегти набір').click();
    await fixture.whenStable();
    expect(root.querySelector('[role=alert]')).toBeTruthy();
    expect(root.querySelector<HTMLInputElement>('[aria-label="Кількість фігур 1"]')!.value).toBe(
      '8',
    );
    expect(settings().counts[0]).toBe(10);
  });
});
