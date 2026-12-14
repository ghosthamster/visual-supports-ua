import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { defaultNumiconSettings, type NumiconSettings } from '../../core/numicon';
import { NumiconSettingsService } from '../../core/services/numicon-settings.service';
import { button, enter } from '../library/test-controls';
import { NumiconPanel } from './numicon-panel';

describe('NumiconPanel', () => {
  let fixture: ComponentFixture<NumiconPanel>;
  let root: HTMLElement;
  const settings = signal(defaultNumiconSettings());
  const save = vi.fn(async (value: NumiconSettings) => settings.set(structuredClone(value)));

  beforeEach(async () => {
    settings.set(defaultNumiconSettings());
    save.mockClear();
    TestBed.configureTestingModule({
      providers: [
        { provide: NumiconSettingsService, useValue: { settings, loaded: signal(true), save } },
      ],
    });
    fixture = TestBed.createComponent(NumiconPanel);
    root = fixture.nativeElement;
    await fixture.whenStable();
  });

  it('previews colour edits without mutating the stored set and resets one or all', async () => {
    enter(root, '[aria-label="Колір фігури 1"]', '#123456');
    enter(root, '[aria-label="Колір фігури 2"]', '#987654');
    await fixture.whenStable();
    expect(root.querySelector('app-numicon-piece path')?.getAttribute('fill')).toBe('#123456');
    expect(settings()).toEqual(defaultNumiconSettings());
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
