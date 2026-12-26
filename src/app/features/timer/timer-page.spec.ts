import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VOCABULARY_LOADER } from '../../core/services/vocabulary.service';
import { ShowSoundService } from '../boards/show-sound.service';
import { TimerPage } from './timer-page';
import { TIMER_STORAGE_KEY } from './timer-settings';
import { ScreenWakeLock } from './wake-lock.service';

describe('TimerPage', () => {
  let fixture: ComponentFixture<TimerPage>;
  let root: HTMLElement;
  const wakeLock = { acquire: vi.fn(async () => true), release: vi.fn(async () => undefined) };

  function create(): void {
    fixture = TestBed.createComponent(TimerPage);
    fixture.detectChanges();
    root = fixture.nativeElement;
  }

  const byText = (selector: string, text: string | RegExp) =>
    Array.from(root.querySelectorAll<HTMLElement>(selector)).find((el) =>
      typeof text === 'string'
        ? el.textContent!.trim() === text
        : text.test(el.textContent!.trim()),
    )!;
  const flush = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const stored = () => JSON.parse(localStorage.getItem(TIMER_STORAGE_KEY) ?? 'null');

  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    TestBed.configureTestingModule({
      providers: [{ provide: ScreenWakeLock, useValue: wakeLock }],
    });
  });

  afterEach(() => {
    fixture?.destroy();
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('offers the six presets and marks the chosen one', async () => {
    create();
    const presets = Array.from(root.querySelectorAll('.presets button'), (b) =>
      b.textContent!.trim(),
    );
    expect(presets).toEqual(['1 хв', '2 хв', '3 хв', '5 хв', '10 хв', '15 хв']);
    expect(byText('.presets button', '5 хв').getAttribute('aria-pressed')).toBe('true');
    byText('.presets button', '10 хв').click();
    await flush();
    expect(byText('.presets button', '10 хв').getAttribute('aria-pressed')).toBe('true');
    expect(byText('.presets button', '5 хв').getAttribute('aria-pressed')).toBe('false');
    expect(root.querySelector('.total')?.textContent).toContain('10 хвилин');
    expect(stored().durationSec).toBe(600);
  });

  it('adjusts a custom time with minute and second steppers within limits', async () => {
    create();
    byText('.presets button', '1 хв').click();
    await flush();
    const secondsPlus = root.querySelector<HTMLButtonElement>('[aria-label="Більше секунд"]')!;
    secondsPlus.click();
    secondsPlus.click();
    await flush();
    expect(root.querySelector('.total')?.textContent).toContain('1 хвилина 10 секунд');
    root.querySelector<HTMLButtonElement>('[aria-label="Більше хвилин"]')!.click();
    await flush();
    expect(stored().durationSec).toBe(130);
    // The shortest allowed time is 5 seconds: the minus buttons stop there.
    byText('.presets button', '1 хв').click();
    for (let i = 0; i < 20; i++) {
      root.querySelector<HTMLButtonElement>('[aria-label="Менше хвилин"]')!.click();
      root.querySelector<HTMLButtonElement>('[aria-label="Менше секунд"]')!.click();
      fixture.detectChanges();
    }
    expect(stored().durationSec).toBe(5);
    expect(root.querySelector<HTMLButtonElement>('[aria-label="Менше секунд"]')!.disabled).toBe(
      true,
    );
  });

  it('chooses a colour with radio buttons', async () => {
    create();
    const radios = root.querySelectorAll<HTMLInputElement>('input[name="timer-color"]');
    expect(radios).toHaveLength(4);
    expect(radios[0].checked).toBe(true);
    radios[2].click();
    await flush();
    expect(stored().color).toBe('blue');
    expect(radios[2].checked).toBe(true);
  });

  it('retries a failed picture search without retyping the alias', async () => {
    const loader = vi
      .fn(async () => [{ uk: 'пити', aliases: ['напитися'], arasaacId: 2 }])
      .mockRejectedValueOnce(new Error('offline'));
    TestBed.overrideProvider(VOCABULARY_LOADER, { useValue: loader });
    create();
    const search = root.querySelector<HTMLInputElement>('input[type="search"]')!;
    search.value = 'напитися';
    search.dispatchEvent(new Event('input'));
    await flush();
    expect(root.querySelector('.empty')?.textContent).toContain('Не вдалося завантажити словник');
    root.querySelector<HTMLButtonElement>('.empty button')!.click();
    fixture.detectChanges();
    expect(root.querySelector('.empty')?.textContent).toContain('Завантажуємо словник');
    await flush();
    expect(byText('.option', 'пити')).toBeTruthy();
    expect(search.value).toBe('напитися');
    expect(loader).toHaveBeenCalledTimes(2);
  });

  it('picks, searches and removes the «потім» picture, loaded with crossorigin', async () => {
    create();
    expect(root.querySelector('.picked')).toBeNull();
    const popular = root.querySelectorAll<HTMLImageElement>('.options img');
    expect(popular.length).toBeGreaterThan(8);
    popular.forEach((img) => expect(img.getAttribute('crossorigin')).toBe('anonymous'));

    const search = root.querySelector<HTMLInputElement>('input[type="search"]')!;
    search.value = 'пити';
    search.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(root.querySelector('.empty')?.textContent).toContain('Завантажуємо словник');
    await flush();
    // Searching needs the lazy dictionary (aliases), so the first search shows a loading line.
    await vi.waitFor(async () => {
      await flush();
      expect(byText('.option', 'пити')).toBeTruthy();
    });
    const option = byText('.option', 'пити');
    option.click();
    await flush();
    expect(root.querySelector('.picked strong')?.textContent).toBe('пити');
    expect(byText('.option', 'пити').getAttribute('aria-pressed')).toBe('true');
    expect(stored().then.label).toBe('пити');

    byText('button', 'Прибрати').click();
    await flush();
    expect(root.querySelector('.picked')).toBeNull();
    expect(stored().then).toBeNull();

    search.value = 'zzzzzz';
    search.dispatchEvent(new Event('input'));
    await flush();
    expect(root.textContent).toContain('Нічого не знайдено');
  });

  it('keeps digits off and sound on by default, and remembers the choices', async () => {
    create();
    const [digits, sound] = Array.from(
      root.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'),
    );
    expect(digits.checked).toBe(false);
    expect(sound.checked).toBe(true);
    digits.click();
    sound.click();
    await flush();
    expect(stored()).toMatchObject({ showDigits: true, sound: false });
  });

  it('restores the last settings', async () => {
    localStorage.setItem(
      TIMER_STORAGE_KEY,
      JSON.stringify({
        durationSec: 900,
        color: 'gold',
        then: { arasaacId: 6061, label: 'пити' },
        showDigits: true,
        sound: false,
      }),
    );
    create();
    expect(byText('.presets button', '15 хв').getAttribute('aria-pressed')).toBe('true');
    expect(root.querySelector<HTMLInputElement>('input[value="gold"]')!.checked).toBe(true);
    expect(root.querySelector('.picked strong')?.textContent).toBe('пити');
  });

  it('does not break when storage is unavailable', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied');
    });
    create();
    byText('.presets button', '2 хв').click();
    fixture.detectChanges();
    expect(byText('.presets button', '2 хв').getAttribute('aria-pressed')).toBe('true');
  });

  it('starts the full-screen timer in the show dialog and returns on exit', async () => {
    create();
    // jsdom has no native <dialog> modal support.
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
      this.open = true;
    };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
      this.open = false;
    };
    const sound = fixture.debugElement.injector.get(ShowSoundService);
    const unlock = vi.spyOn(sound, 'unlock').mockImplementation(() => undefined);
    const stopAll = vi.spyOn(sound, 'stopAll');
    const close = vi.spyOn(sound, 'close');

    root.querySelector<HTMLButtonElement>('button.start')!.click();
    await flush();
    expect(stopAll).toHaveBeenCalledTimes(1);
    expect(unlock).toHaveBeenCalledTimes(1);
    expect(sound.enabled()).toBe(true);
    const dialog = root.querySelector('dialog.show-dialog');
    expect(dialog).toBeTruthy();
    expect(dialog!.querySelector('app-timer-run [role="timer"]')).toBeTruthy();
    // The shared sound setting lives in the timer's own controls, not in a second corner button.
    expect(dialog!.querySelector('.corner-btn--sound')).toBeNull();
    const timerSoundBtn = Array.from(dialog!.querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => b.textContent?.trim() === 'Звук',
    )!;
    expect(timerSoundBtn.getAttribute('aria-pressed')).toBe('true');

    // Leaving the view (the same path as a completed long-press) returns to setup and closes audio.
    (fixture.componentInstance as unknown as { stop(): void }).stop();
    await flush();
    expect(close).toHaveBeenCalledTimes(1);
    expect(root.querySelector('app-timer-run')).toBeNull();

    // Restarting clears any stale audio and unlocks a fresh context.
    stopAll.mockClear();
    root.querySelector<HTMLButtonElement>('button.start')!.click();
    await flush();
    expect(stopAll).toHaveBeenCalledTimes(1);
    expect(unlock).toHaveBeenCalledTimes(2);
  });

  it('turns the end sound off in the shared service when the setting is off', async () => {
    localStorage.setItem(TIMER_STORAGE_KEY, JSON.stringify({ sound: false }));
    create();
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
      this.open = true;
    };
    const sound = fixture.debugElement.injector.get(ShowSoundService);
    vi.spyOn(sound, 'unlock').mockImplementation(() => undefined);
    root.querySelector<HTMLButtonElement>('button.start')!.click();
    await flush();
    expect(sound.enabled()).toBe(false);
    const timerSoundBtn = Array.from(
      root.querySelectorAll<HTMLButtonElement>('app-timer-run button'),
    ).find((b) => b.textContent?.trim() === 'Звук')!;
    expect(timerSoundBtn.getAttribute('aria-pressed')).toBe('false');
  });

  it('opens the sheet «Скільки днів до…» without touching the stored timer', async () => {
    create();
    const modes = () =>
      Array.from(root.querySelectorAll('.modes .choice'), (b) => b.getAttribute('aria-pressed'));
    byText('.choice', 'Скільки днів до…').click();
    await flush();
    expect(modes()).toEqual(['false', 'false', 'true']);
    expect(root.querySelector('.start')).toBeNull();
    expect(stored()).toBeNull();
    byText('.choice', 'На час').click();
    await flush();
    expect(modes()).toEqual(['true', 'false', 'false']);
    expect(root.querySelector('.start')).not.toBeNull();
  });
});
