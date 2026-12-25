import { By } from '@angular/platform-browser';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { of } from 'rxjs';
import { routes } from '../../app.routes';
import type { Story } from '../../core/models';
import { ChildProfileRepository } from '../../core/services/child-profile-repository';
import { RecordingRepository } from '../../core/services/recording-repository';
import { StoryRepository } from '../../core/services/story-repository';
import { SymbolLibraryService } from '../../core/services/symbol-library.service';
import { VoiceRecorder } from '../recording/voice-recorder';
import { StoryEditorPage } from './story-editor-page';

describe('StoryEditorPage teacher recordings', () => {
  let harness: RouterTestingHarness;
  let page: StoryEditorPage;
  let root: HTMLElement;
  let story: Story;

  const repo = {
    stories: of([]),
    get: vi.fn<StoryRepository['get']>(),
    save: vi.fn<StoryRepository['save']>(),
    duplicateForEach: vi.fn<StoryRepository['duplicateForEach']>(),
  };
  const recordings = {
    add: vi.fn(),
    delete: vi.fn(async () => undefined),
    blobs: vi.fn(async () => new Map()),
  };

  const recorders = () =>
    harness.fixture.debugElement
      .queryAll(By.directive(VoiceRecorder))
      .map((element) => element.componentInstance as VoiceRecorder);
  const settle = async () => {
    // The editor saves 500 ms after a text edit, at once after a recording.
    await page.session.flush();
    harness.detectChanges();
    await harness.fixture.whenStable();
  };
  const savedPages = () => repo.save.mock.calls.at(-1)![0].pages;

  beforeEach(async () => {
    vi.clearAllMocks();
    story = {
      id: 'story-1',
      title: 'Я мию руки',
      createdAt: 1,
      updatedAt: 1,
      pages: [
        { symbolIds: [], text: 'Перша сторінка.', recordingId: 'clip-a' },
        { symbolIds: [], text: 'Друга сторінка.' },
      ],
      style: { fontSize: 'L', letterCase: 'asTyped', fontFamily: 'Nunito' },
    };
    repo.get.mockImplementation(async () => story);
    repo.save.mockImplementation(
      async (changed) => (story = { ...changed, updatedAt: story.updatedAt + 1 }),
    );
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes),
        { provide: StoryRepository, useValue: repo },
        { provide: RecordingRepository, useValue: recordings },
        {
          provide: SymbolLibraryService,
          useValue: {
            get: async () => undefined,
            all: async () => [],
            recent: async () => [],
            favourites: async () => [],
            photos: async () => [],
            acquireObjectUrl: () => '',
            releaseObjectUrl: () => undefined,
          },
        },
        { provide: ChildProfileRepository, useValue: { profiles: of([]) } },
      ],
    });
    harness = await RouterTestingHarness.create();
    page = await harness.navigateByUrl('/stories/story-1/edit', StoryEditorPage);
    await harness.fixture.whenStable();
    harness.detectChanges();
    root = harness.routeNativeElement as HTMLElement;
  });
  afterEach(() => vi.restoreAllMocks());

  it('has one labelled recorder per page that knows the page recording', () => {
    const items = recorders();
    expect(items).toHaveLength(2);
    expect(items.map((item) => item.recordingId())).toEqual(['clip-a', undefined]);
    expect(items.map((item) => item.label())).toEqual(['сторінка 1', 'сторінка 2']);
    expect(root.querySelector('.voice-area h3')?.textContent).toContain('Мій голос для сторінки 1');
    expect(root.querySelector('[aria-label="Власний голос: сторінка 2"]')).not.toBeNull();
  });

  it('a new recording is saved on the page at once and announced', async () => {
    recorders()[1].recorded.emit('clip-b');
    await settle();
    expect(savedPages().map((p) => p.recordingId)).toEqual(['clip-a', 'clip-b']);
    expect(root.querySelector('.sr-only[role="status"]')?.textContent).toContain(
      'До сторінки 2 додано запис голосу.',
    );
    expect(recorders()[1].recordingId()).toBe('clip-b');
  });

  it('removing a recording clears it from the page, and the save keeps it for undo', async () => {
    recorders()[0].removed.emit();
    await settle();
    expect(savedPages()[0]).not.toHaveProperty('recordingId');
    expect(repo.save.mock.calls.at(-1)![2]?.drafts).toBe(recorders()[0].drafts());
    expect(root.querySelector('.sr-only[role="status"]')?.textContent).toContain(
      'Зі сторінки 1 видалено запис голосу.',
    );

    root.querySelector<HTMLButtonElement>('.undo')!.click();
    await settle();
    expect(savedPages()[0].recordingId).toBe('clip-a');
  });

  it('moving a page carries its recording along', async () => {
    root
      .querySelector<HTMLButtonElement>('button[aria-label="Перемістити сторінку 1 нижче"]')!
      .click();
    await settle();
    expect(savedPages().map((p) => p.recordingId)).toEqual([undefined, 'clip-a']);
  });

  it('page tools and undo wait while a clip is being recorded or stored', () => {
    recorders()[1].working.set(true);
    harness.detectChanges();
    const disabled = (label: string) =>
      root.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!.disabled;
    expect(disabled('Перемістити сторінку 1 нижче')).toBe(true);
    expect(disabled('Видалити сторінку 2')).toBe(true);
    recorders()[1].working.set(false);
    harness.detectChanges();
    expect(disabled('Перемістити сторінку 1 нижче')).toBe(false);
  });

  it('auto-read is a labelled checkbox, off by default, stored on the story', async () => {
    const box = root.querySelector<HTMLInputElement>('.checkbox-field input')!;
    expect(box.checked).toBe(false);
    expect(root.querySelector('.checkbox-field')?.textContent).toContain(
      'Читати сторінки вголос автоматично',
    );
    expect(box.getAttribute('aria-describedby')).toBe('auto-read-hint');
    box.click();
    await settle();
    expect(repo.save.mock.calls.at(-1)![0].autoRead).toBe(true);
    expect(root.querySelector('.sr-only[role="status"]')?.textContent).toContain(
      'читатимуться вголос автоматично',
    );
    root.querySelector<HTMLInputElement>('.checkbox-field input')!.click();
    await settle();
    expect(repo.save.mock.calls.at(-1)![0].autoRead).toBe(false);
  });

  it('saves the clip before navigating away even if Stop lands during a story save', async () => {
    const recorder = recorders()[1];
    let finishSave!: () => void;
    const saving = new Promise<void>((resolve) => (finishSave = resolve));
    repo.save.mockImplementationOnce(async (changed) => {
      await saving;
      return (story = { ...changed, updatedAt: story.updatedAt + 1 });
    });
    root.querySelector<HTMLInputElement>('.checkbox-field input')!.click();
    const leaving = TestBed.inject(Router).navigateByUrl('/stories');
    await vi.waitFor(() => expect(repo.save).toHaveBeenCalledOnce());

    let finishClip!: () => void;
    const stored = new Promise<void>((resolve) => (finishClip = resolve));
    const pending = vi.spyOn(recorder, 'pendingStore').mockReturnValue(stored);
    finishSave();
    await vi.waitFor(() => expect(pending).toHaveBeenCalled());
    expect(TestBed.inject(Router).url).toBe('/stories/story-1/edit');
    recorder.recorded.emit('clip-b');
    finishClip();
    expect(await leaving).toBe(true);
    expect(story.pages[1].recordingId).toBe('clip-b');
  });

  it('does not replace the page being recorded with a different page from another tab', async () => {
    recorders()[1].working.set(true);
    story = { ...story, updatedAt: 10, pages: [...story.pages].reverse() };
    await page.session.checkForChanges();
    harness.detectChanges();
    expect(page.session.status()).toBe('conflict');
    expect(root.querySelector<HTMLButtonElement>('.conflict button')!.disabled).toBe(true);
    expect(page.session.story()?.pages[1].text).toBe('Друга сторінка.');
  });

  it('asks before a fragment of an interrupted recording is lost', async () => {
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
    expect(await page.canLeave()).toBe(true);
    expect(ask).not.toHaveBeenCalled();

    recorders()[1].fragment.set({ blob: new Blob(['a']), durationMs: 900, interrupted: true });
    harness.detectChanges();
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(await page.canLeave()).toBe(false);
    expect(ask).toHaveBeenCalledOnce();
    ask.mockReturnValue(true);
    expect(await page.canLeave()).toBe(true);
  });

  it('asks before closing the tab while a clip is being stored', () => {
    vi.spyOn(recorders()[1], 'pendingStore').mockImplementation(
      () => new Promise<void>(() => undefined),
    );
    harness.detectChanges();
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });

  it('discards draft audio on reload, even if the page recorder is reused', async () => {
    const drafts = recorders()[0].drafts()!;
    expect(drafts).toBe(page.session.recordingDrafts());
    await page.session.reload();
    harness.detectChanges();
    expect(recorders()[0].drafts()).not.toBe(drafts);
  });

  it('shows a notice when a save had to drop a clip that is gone from this device', async () => {
    repo.save.mockImplementationOnce(async (changed) => {
      story = {
        ...changed,
        pages: changed.pages.map((p) => ({ symbolIds: p.symbolIds, text: p.text })),
        updatedAt: story.updatedAt + 1,
      };
      return story;
    });
    recorders()[1].recorded.emit('clip-ghost');
    await settle();
    expect(root.querySelector('.error-banner[role="status"]')?.textContent).toContain(
      'Запис голосу не знайдено',
    );
    expect(recorders()[1].recordingId()).toBeUndefined();
  });
});
