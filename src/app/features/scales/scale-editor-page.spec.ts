import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { routes } from '../../app.routes';
import { defaultScaleLevels, type Scale } from '../../core/scale';
import { RecordingRepository } from '../../core/services/recording-repository';
import { ScaleRepository } from '../../core/services/scale-repository';
import { setupTestDb } from '../../core/services/test-db';
import { audioBlob } from '../../core/testing/seed';
import { VoiceRecorder } from '../recording/voice-recorder';
import { ScaleEditorPage } from './scale-editor-page';

function makeScale(overrides: Partial<Scale> = {}): Scale {
  return {
    id: 'scale-1',
    title: 'Мій голос',
    levelCount: 5,
    levels: defaultScaleLevels(5).map((level) => ({ ...level, label: `Рівень ${level.number}` })),
    orientation: 'vertical',
    sound: false,
    createdAt: 1,
    updatedAt: 100,
    ...overrides,
  };
}

/** Mirrors the repository: trims text and bumps the revision. */
function persist(scale: Scale, updatedAt: number): Scale {
  return {
    ...scale,
    title: scale.title.trim(),
    levels: scale.levels.map((level) => ({ ...level, label: level.label.trim() })),
    updatedAt,
  };
}

/**
 * Autosave runs 250 ms after the last edit. Wait for what it does instead of sleeping a fixed
 * time: on a busy machine a fixed sleep ends before the save has happened.
 */
const eventually = (check: () => void) => vi.waitFor(check, { timeout: 4000, interval: 20 });

describe('ScaleEditorPage', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function open(repoStub: Record<string, unknown>) {
    TestBed.configureTestingModule({
      providers: [provideRouter(routes), { provide: ScaleRepository, useValue: repoStub }],
    });
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/scales/scale-1', ScaleEditorPage);
    await harness.fixture.whenStable();
    harness.detectChanges();
    return harness;
  }

  async function settle(harness: RouterTestingHarness) {
    for (let i = 0; i < 6; i++) await Promise.resolve();
    await harness.fixture.whenStable();
    harness.detectChanges();
  }

  it('keeps spaces typed while autosave is running and trims on blur', async () => {
    let revision = 100;
    const saves: Scale[] = [];
    const repoStub = {
      get: vi.fn(async () => makeScale()),
      pictures: vi.fn(async () => new Map()),
      save: vi.fn(async (scale: Scale) => {
        saves.push(scale);
        return persist(scale, ++revision);
      }),
    };
    const harness = await open(repoStub);
    const root = harness.routeNativeElement!;
    const label = Array.from(
      root.querySelectorAll<HTMLInputElement>('.level-card input.vs-control'),
    )[0];

    label.value = 'Тихий ';
    label.dispatchEvent(new Event('input'));
    await eventually(() => expect(saves.at(-1)?.levels[0].label).toBe('Тихий '));
    await settle(harness);
    expect(label.value).toBe('Тихий ');

    label.value = 'Тихий голос';
    label.dispatchEvent(new Event('input'));
    await eventually(() => expect(saves.at(-1)?.levels[0].label).toBe('Тихий голос'));
    await settle(harness);
    expect(label.value).toBe('Тихий голос');

    label.value = 'Тихий голос  ';
    label.dispatchEvent(new Event('input'));
    label.dispatchEvent(new Event('blur'));
    await settle(harness);
    expect(label.value).toBe('Тихий голос');
    expect(saves.at(-1)?.levels[0].label).toBe('Тихий голос');
  });

  it.each([
    ['pagehide', () => window.dispatchEvent(new Event('pagehide'))],
    [
      'visibilitychange',
      () => {
        vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
        document.dispatchEvent(new Event('visibilitychange'));
      },
    ],
  ])('saves at once when the page is hidden (%s)', async (_name, hide) => {
    const save = vi.fn(async (scale: Scale) => persist(scale, 101));
    const harness = await open({
      get: vi.fn(async () => makeScale()),
      pictures: vi.fn(async () => new Map()),
      save,
    });
    const label = harness.routeNativeElement!.querySelector<HTMLInputElement>(
      '.level-card input.vs-control',
    )!;
    // Nothing to save: hiding the page writes nothing.
    window.dispatchEvent(new Event('pagehide'));
    expect(save).not.toHaveBeenCalled();
    label.value = 'Тихо';
    label.dispatchEvent(new Event('input'));
    hide();
    expect(save).toHaveBeenCalledOnce();
    expect(save.mock.calls[0][0].levels[0].label).toBe('Тихо');
    vi.restoreAllMocks();
  });

  it('asks before a fragment of an interrupted recording is lost, and keeps its level', async () => {
    const harness = await open({
      get: vi.fn(async () => makeScale()),
      pictures: vi.fn(async () => new Map()),
      save: vi.fn(async (scale: Scale) => persist(scale, 101)),
    });
    const root = harness.routeNativeElement!;
    const page = harness.routeDebugElement!.componentInstance as ScaleEditorPage;
    const recorder = harness.fixture.debugElement.queryAll(By.directive(VoiceRecorder))[4]
      .componentInstance as VoiceRecorder;
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
    expect(root.textContent).toContain('✓ Збережено');

    recorder.fragment.set({ blob: new Blob(['a']), durationMs: 900, interrupted: true });
    await settle(harness);
    expect(root.textContent).not.toContain('✓ Збережено');
    expect(root.textContent).toContain('Збережено не все');
    expect(root.querySelector<HTMLSelectElement>('.settings-panel select')!.disabled).toBe(true);
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(await page.canLeave()).toBe(false);
    expect(ask).toHaveBeenCalledOnce();

    recorder.fragment.set(undefined);
    expect(await page.canLeave()).toBe(true);
    expect(ask).toHaveBeenCalledOnce();
  });

  it('does not overwrite the draft with the trimmed repository result while a save is in flight', async () => {
    let revision = 100;
    const resolvers: (() => void)[] = [];
    const repoStub = {
      get: vi.fn(async () => makeScale()),
      pictures: vi.fn(async () => new Map()),
      save: vi.fn(
        (scale: Scale) =>
          new Promise<Scale>((resolve) => {
            resolvers.push(() => resolve(persist(scale, ++revision)));
          }),
      ),
    };
    const harness = await open(repoStub);
    const label = harness.routeNativeElement!.querySelectorAll<HTMLInputElement>(
      '.level-card input.vs-control',
    )[0];

    label.value = 'Тихий ';
    label.dispatchEvent(new Event('input'));
    await eventually(() => expect(resolvers).toHaveLength(1));
    resolvers[0]();
    await settle(harness);
    // Autosave finished; the field still holds the untrimmed draft the user is typing.
    expect(label.value).toBe('Тихий ');

    label.value = 'Тихий голос';
    label.dispatchEvent(new Event('input'));
    await eventually(() => expect(repoStub.save).toHaveBeenCalledTimes(2));
    const last = repoStub.save.mock.calls.at(-1)![0] as Scale;
    expect(last.levels[0].label).toBe('Тихий голос');
    expect(last.updatedAt).toBe(101);
  });

  it('restores removed levels when the level count is raised again', async () => {
    let revision = 100;
    const repoStub = {
      get: vi.fn(async () =>
        makeScale({
          levels: defaultScaleLevels(5).map((level) => ({
            ...level,
            label: `Свій ${level.number}`,
            strategy: `Дія ${level.number}`,
          })),
        }),
      ),
      pictures: vi.fn(async () => new Map()),
      save: vi.fn(async (scale: Scale) => persist(scale, ++revision)),
    };
    const harness = await open(repoStub);
    const root = harness.routeNativeElement!;
    const select = root.querySelector<HTMLSelectElement>('select')!;

    select.value = '3';
    select.dispatchEvent(new Event('change'));
    await settle(harness);
    expect(root.querySelectorAll('.level-card')).toHaveLength(3);
    expect(root.textContent).toContain('Рівні 4–5 приховано');

    select.value = '5';
    select.dispatchEvent(new Event('change'));
    await settle(harness);
    const saved = repoStub.save.mock.calls.at(-1)![0] as Scale;
    expect(saved.levels.map((l) => l.label)).toEqual([1, 2, 3, 4, 5].map((n) => `Свій ${n}`));
    expect(saved.levels[4].strategy).toBe('Дія 5');
    expect(root.textContent).not.toContain('приховано');
  });

  it('removes a picture the repository dropped from the draft and tells the user', async () => {
    let revision = 100;
    const repoStub = {
      get: vi.fn(async () =>
        makeScale({
          levels: defaultScaleLevels(5).map((l, i) => ({
            ...l,
            symbolId: i === 1 ? 'photo:gone' : null,
          })),
        }),
      ),
      pictures: vi.fn(async () => new Map()),
      save: vi.fn(async (scale: Scale) => ({
        ...persist(scale, ++revision),
        levels: scale.levels.map((l) => ({ ...l, symbolId: null })),
      })),
    };
    const harness = await open(repoStub);
    const root = harness.routeNativeElement!;
    const title = root.querySelector<HTMLInputElement>('input.vs-control')!;
    title.value = 'Інша назва';
    title.dispatchEvent(new Event('input'));
    await eventually(() => expect(repoStub.save).toHaveBeenCalled());
    await settle(harness);
    expect(root.textContent).toContain('Піктограму не знайдено');
    expect(root.querySelectorAll('.clear-symbol-btn')).toHaveLength(0);
  });

  it('keeps the clip of a level cut off by a lower count safe from the start-up sweep', async () => {
    const db = setupTestDb();
    let revision = 100;
    const repoStub = {
      get: vi.fn(async () =>
        makeScale({
          levels: defaultScaleLevels(5).map((level, i) => ({
            ...level,
            label: `Свій ${level.number}`,
            ...(i === 4 ? { recordingId: 'old-clip' } : {}),
          })),
        }),
      ),
      pictures: vi.fn(async () => new Map()),
      save: vi.fn(async (scale: Scale) => persist(scale, ++revision)),
    };
    const harness = await open(repoStub);
    const recordings = TestBed.inject(RecordingRepository);
    // The clip is old and, as far as the database knows, no scale uses it any more.
    await db.recordings.put({
      id: 'old-clip',
      blob: audioBlob(1500, 1),
      mimeType: 'audio/webm',
      durationMs: 1000,
      createdAt: 1,
    });
    const root = harness.routeNativeElement!;
    const select = root.querySelector<HTMLSelectElement>('select')!;
    const later = Date.now() + 25 * 60 * 60 * 1000;

    select.value = '3';
    select.dispatchEvent(new Event('change'));
    await settle(harness);
    expect((repoStub.save.mock.calls.at(-1)![0] as Scale).levels).toHaveLength(3);

    // The editor still holds level 5, so a sweep in this tab leaves its clip alone.
    expect(await recordings.sweepOrphans(later)).toEqual([]);
    expect(await recordings.get('old-clip')).toBeDefined();

    // Raising the count brings the level, with its clip, back.
    select.value = '5';
    select.dispatchEvent(new Event('change'));
    await settle(harness);
    const restored = repoStub.save.mock.calls.at(-1)![0] as Scale;
    expect(restored.levels[4].recordingId).toBe('old-clip');
    // Not stored (the save above is a stub): the sweep still leaves its clip alone.
    expect(await recordings.sweepOrphans(later)).toEqual([]);
    await db.delete();
  });

  describe('with an empty field', () => {
    const type = (input: HTMLInputElement, value: string) => {
      input.value = value;
      input.dispatchEvent(new Event('input'));
    };
    const labelInputs = (root: HTMLElement) =>
      Array.from(
        root.querySelectorAll<HTMLInputElement>('.level-card label.field:first-child input'),
      );

    async function openStored() {
      let stored = makeScale();
      const repoStub = {
        get: vi.fn(async () => stored),
        pictures: vi.fn(async () => new Map()),
        save: vi.fn(async (scale: Scale) => (stored = persist(scale, stored.updatedAt + 1))),
      };
      const harness = await open(repoStub);
      const instance = harness.fixture.debugElement.query(By.directive(ScaleEditorPage))
        .componentInstance as ScaleEditorPage;
      return { harness, instance, root: harness.routeNativeElement!, stored: () => stored };
    }

    it('saves every other edit, keeps the last good text and says so beside the field', async () => {
      const { harness, instance, root, stored } = await openStored();
      type(labelInputs(root)[1], '');
      type(labelInputs(root)[0], 'Шепіт');
      type(root.querySelector<HTMLInputElement>('.field--title input')!, '');
      await eventually(() => expect(stored().levels[0].label).toBe('Шепіт'));
      await settle(harness);
      expect(stored().title).toBe('Мій голос');
      expect(stored().levels[1].label).toBe('Рівень 2');
      expect(labelInputs(root)[1].value).toBe('');

      const input = labelInputs(root)[1];
      expect(input.getAttribute('aria-invalid')).toBe('true');
      const note = root.querySelector('#' + input.getAttribute('aria-describedby'));
      expect(note?.textContent).toContain('«Рівень 2»');
      expect(root.querySelector('.save-status')?.textContent?.trim()).toBe('Збережено не все');
      expect(root.querySelector('app-save-problem')?.textContent).toContain('Введіть назву шкали');

      const unload = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(unload);
      expect(unload.defaultPrevented).toBe(true);
      const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
      expect(await instance.canLeave()).toBe(false);
      expect(ask).toHaveBeenCalledOnce();
    });

    it('still has the last good label of a level that was cut off empty and brought back', async () => {
      const { harness, root, stored } = await openStored();
      type(labelInputs(root)[4], '');
      const select = root.querySelector<HTMLSelectElement>('select')!;
      for (const count of ['3', '5']) {
        select.value = count;
        select.dispatchEvent(new Event('change'));
        await settle(harness);
      }
      expect(labelInputs(root)[4].value).toBe('');
      expect(stored().levels.map((level) => level.label)).toEqual(
        [1, 2, 3, 4, 5].map((n) => `Рівень ${n}`),
      );
    });
  });
});
