import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '../../app.routes';
import { defaultScaleLevels, type Scale } from '../../core/scale';
import { ScaleRepository } from '../../core/services/scale-repository';
import { UkSpeechService } from '../../core/services/uk-speech.service';
import { KidSession } from '../kid-home/kid-session';
import { ScaleShowPage } from './scale-show-page';

function makeScale(overrides: Partial<Scale> = {}): Scale {
  return {
    id: 'scale-1',
    title: 'Мій голос',
    levelCount: 3,
    levels: defaultScaleLevels(3).map((level) => ({
      ...level,
      label: `Рівень ${level.number}`,
      strategy: `Крок ${level.number}`,
    })),
    orientation: 'vertical',
    sound: false,
    createdAt: 1,
    updatedAt: 100,
    ...overrides,
  };
}

describe('ScaleShowPage', () => {
  beforeEach(() => {
    sessionStorage.clear();
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
      this.open = true;
    };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
      this.open = false;
    };
  });

  afterEach(() => {
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it('names only the labels and strategies that nothing here can say', async () => {
    const initial = makeScale({ sound: true });
    vi.spyOn(UkSpeechService.prototype, 'silent').mockImplementation((texts) =>
      texts.filter((text) => text === 'Крок 2'),
    );
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes),
        {
          provide: ScaleRepository,
          useValue: { get: async () => initial, pictures: async () => new Map() },
        },
      ],
    });
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/scales/scale-1/show', ScaleShowPage);
    await harness.fixture.whenStable();
    harness.detectChanges();
    const note = harness.routeNativeElement!.querySelector('.selected-banner .muted-note');
    expect(note?.textContent).toBe('Без звуку: «Крок 2»');
  });

  it('keeps the place of the choice from the start, as large as its longest text', async () => {
    const initial = makeScale();
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes),
        {
          provide: ScaleRepository,
          useValue: { get: async () => initial, pictures: async () => new Map() },
        },
      ],
    });
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/scales/scale-1/show', ScaleShowPage);
    await harness.fixture.whenStable();
    harness.detectChanges();
    const root = harness.routeNativeElement!;
    // Hidden copies of every possible text give the place its size; assistive tech skips them.
    const copies = [...root.querySelectorAll('.chosen > .is-size')];
    const sizes = () => copies.map((copy) => copy.textContent!.replace(/\s+/g, ' ').trim());
    const before = sizes();
    expect(before.slice(0, 3)).toEqual(
      initial.levels.map((l) => `${l.number} ${l.label}${l.strategy}`),
    );
    expect(copies.every((copy) => copy.getAttribute('aria-hidden') === 'true')).toBe(true);
    const status = root.querySelector('.selected-banner')!;
    expect(status.getAttribute('role')).toBe('status');
    expect(status.textContent).toContain('Вибери свій рівень');

    root.querySelectorAll<HTMLButtonElement>('.level-btn')[1].click();
    harness.detectChanges();
    // The same element, so a screen reader hears the change.
    expect(root.querySelector('.selected-banner')).toBe(status);
    expect(status.textContent).toContain('Крок 2');
    expect(status.textContent).not.toContain('Вибери');
    expect([...root.querySelectorAll('.chosen > .is-size')]).toEqual(copies);
    expect(sizes()).toEqual(before);
  });

  it('passes the level number, label and optional strategy separately for dictionary playback', async () => {
    const initial = makeScale({ sound: true });
    delete initial.levels[1].strategy;
    const speak = vi.spyOn(UkSpeechService.prototype, 'speak').mockImplementation(() => undefined);
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes),
        {
          provide: ScaleRepository,
          useValue: {
            get: async () => initial,
            pictures: async () => new Map(),
          },
        },
      ],
    });
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/scales/scale-1/show', ScaleShowPage);
    await harness.fixture.whenStable();
    const buttons = harness.routeNativeElement!.querySelectorAll<HTMLButtonElement>('.level-btn');
    buttons[0].click();
    expect(speak).toHaveBeenCalledWith({
      text: '1. Рівень 1. Крок 1',
      segments: ['один', 'Рівень 1', 'Крок 1'],
      recording: undefined,
    });
    buttons[1].click();
    expect(speak).toHaveBeenLastCalledWith({
      text: '2. Рівень 2',
      segments: ['два', 'Рівень 2'],
      recording: undefined,
    });
  });

  it('serializes concurrent sound toggles and highlights tapped levels', async () => {
    const initial = makeScale({ sound: false, updatedAt: 100 });
    const pendingSaves: { snapshot: Scale; resolve: (saved: Scale) => void }[] = [];

    const repoStub = {
      get: vi.fn(async () => initial),
      pictures: vi.fn(async () => new Map()),
      save: vi.fn(
        (scale: Scale) =>
          new Promise<Scale>((resolve) => {
            pendingSaves.push({ snapshot: scale, resolve });
          }),
      ),
    };

    TestBed.configureTestingModule({
      providers: [provideRouter(routes), { provide: ScaleRepository, useValue: repoStub }],
    });

    const harness = await RouterTestingHarness.create();
    const page = await harness.navigateByUrl('/scales/scale-1/show', ScaleShowPage);
    await harness.fixture.whenStable();
    harness.detectChanges();

    const root = harness.routeNativeElement!;
    const soundBtn = () => root.querySelector<HTMLButtonElement>('.corner-btn--sound')!;

    expect(soundBtn().getAttribute('aria-pressed')).toBe('false');
    soundBtn().click();
    harness.detectChanges();
    expect(repoStub.save).toHaveBeenCalledTimes(1);
    expect(pendingSaves[0].snapshot.sound).toBe(true);

    soundBtn().click();
    harness.detectChanges();
    expect(repoStub.save).toHaveBeenCalledTimes(1);

    pendingSaves[0].resolve({ ...pendingSaves[0].snapshot, updatedAt: 101 });
    await Promise.resolve();
    await Promise.resolve();
    harness.detectChanges();

    expect(repoStub.save).toHaveBeenCalledTimes(2);
    expect(pendingSaves[1].snapshot.sound).toBe(false);
    expect(pendingSaves[1].snapshot.updatedAt).toBe(101);

    pendingSaves[1].resolve({ ...pendingSaves[1].snapshot, updatedAt: 102 });
    await Promise.resolve();
    await Promise.resolve();
    harness.detectChanges();

    const buttons = root.querySelectorAll<HTMLButtonElement>('.level-btn');
    expect(buttons).toHaveLength(3);
    buttons[1].click();
    harness.detectChanges();
    expect(buttons[1].getAttribute('aria-pressed')).toBe('true');
    expect(root.querySelector('.selected-banner')?.textContent).toContain('Крок 2');
    expect(page).toBeTruthy();
  });

  it('allows /scales/:id/show?from=kid inside an active kid session and returns to /kid on exit', async () => {
    const repoStub = {
      get: vi.fn(async () => makeScale()),
      pictures: vi.fn(async () => new Map()),
      save: vi.fn(async (s: Scale) => s),
      scales: Promise.resolve([] as Scale[]),
    };

    TestBed.configureTestingModule({
      providers: [provideRouter(routes), { provide: ScaleRepository, useValue: repoStub }],
    });

    const kidSession = TestBed.inject(KidSession);
    const router = TestBed.inject(Router);
    kidSession.start();

    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/scales/scale-1/show?from=kid', ScaleShowPage);
    await harness.fixture.whenStable();
    harness.detectChanges();

    expect(router.url).toBe('/scales/scale-1/show?from=kid');
    const dialog = harness.routeNativeElement!.querySelector('dialog.show-dialog')!;
    dialog.dispatchEvent(new Event('cancel', { cancelable: true }));
    await harness.fixture.whenStable();
    expect(router.url).toBe('/kid');

    // Without ?from=kid during an active kid session, route guard redirects to /kid.
    await harness.navigateByUrl('/scales/scale-1/show');
    await harness.fixture.whenStable();
    expect(router.url).toBe('/kid');
  });
  it('leaves for /shelter when opened from the shelter hub, with or without a history to go back to', async () => {
    const repoStub = {
      get: vi.fn(async () => makeScale()),
      pictures: vi.fn(async () => new Map()),
      save: vi.fn(async (s: Scale) => s),
      scales: Promise.resolve([] as Scale[]),
    };
    TestBed.configureTestingModule({
      providers: [provideRouter(routes), { provide: ScaleRepository, useValue: repoStub }],
    });
    const router = TestBed.inject(Router);
    const harness = await RouterTestingHarness.create();
    const exit = async () => {
      const dialog = harness.routeNativeElement!.querySelector('dialog.show-dialog')!;
      dialog.dispatchEvent(new Event('cancel', { cancelable: true }));
      await harness.fixture.whenStable();
    };

    // A cold start (a reload): nothing to go back to, yet the exit is the hub, not the editor.
    await harness.navigateByUrl('/scales/scale-1/show?from=shelter', ScaleShowPage);
    await harness.fixture.whenStable();
    harness.detectChanges();
    await exit();
    expect(router.url).toBe('/shelter');

    // With a history that points elsewhere, the exit still goes to the hub.
    await harness.navigateByUrl('/scales');
    await harness.navigateByUrl('/scales/scale-1/show?from=shelter', ScaleShowPage);
    await harness.fixture.whenStable();
    harness.detectChanges();
    await exit();
    expect(router.url).toBe('/shelter');
  });
});
