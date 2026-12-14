import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { routes } from '../../app.routes';
import { defaultScaleLevels, type Scale } from '../../core/scale';
import { RecordingRepository } from '../../core/services/recording-repository';
import { ScaleRepository } from '../../core/services/scale-repository';
import { setupTestDb } from '../../core/services/test-db';
import { audioBlob } from '../../core/testing/seed';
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
    await db.delete();
  });
});
