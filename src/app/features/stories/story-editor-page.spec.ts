import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { of } from 'rxjs';
import { routes } from '../../app.routes';
import type { Story, SymbolRecord } from '../../core/models';
import { ChildProfileRepository } from '../../core/services/child-profile-repository';
import { SettingsService } from '../../core/services/settings.service';
import { StoryConflictError, StoryRepository } from '../../core/services/story-repository';
import { SymbolLibraryService } from '../../core/services/symbol-library.service';
import { StoryEditorPage } from './story-editor-page';
import { MAX_STORY_PAGE_TEXT_LENGTH } from './story-pages';

const soap: SymbolRecord = {
  id: 'arasaac:2964',
  labelUk: 'мило',
  source: 'arasaac',
  sourceId: '2964',
  keywords: ['мило'],
  attribution: '',
  imageBlob: new Blob(['png']),
};

describe('StoryEditorPage', () => {
  let harness: RouterTestingHarness;
  let story: Story;

  const repo = {
    stories: of([]),
    get: vi.fn<StoryRepository['get']>(),
    create: vi.fn<StoryRepository['create']>(),
    save: vi.fn<StoryRepository['save']>(),
    duplicateForEach: vi.fn<StoryRepository['duplicateForEach']>(),
    rename: vi.fn<StoryRepository['rename']>(),
    delete: vi.fn<StoryRepository['delete']>(),
  };

  const library = {
    get: vi.fn<SymbolLibraryService['get']>(),
    all: async () => [soap],
    recent: async () => [soap],
    favourites: async () => [],
    photos: async () => [],
    acquireObjectUrl: vi.fn(() => 'blob:soap'),
    releaseObjectUrl: vi.fn(),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    story = {
      id: 'story-1',
      title: 'Я мию руки',
      createdAt: 1,
      updatedAt: 1,
      pages: [
        { symbolIds: [soap.id], text: 'Перша сторінка.' },
        { symbolIds: [], text: 'Друга сторінка.' },
        { symbolIds: [], text: 'Третя сторінка.' },
      ],
      style: {
        fontSize: 'L',
        letterCase: 'asTyped',
        fontFamily: 'Nunito',
      },
    };
    repo.get.mockImplementation(async (id) => (id === story.id ? story : undefined));
    repo.save.mockImplementation(
      async (changed) => (story = { ...changed, updatedAt: story.updatedAt + 1 }),
    );
    library.get.mockImplementation(async (id) => (id === soap.id ? soap : undefined));

    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes),
        { provide: StoryRepository, useValue: repo },
        { provide: SymbolLibraryService, useValue: library },
        { provide: ChildProfileRepository, useValue: { profiles: of([]) } },
        {
          provide: SettingsService,
          useValue: {
            load: async () => ({
              id: 'app',
              fontFamily: 'Nunito',
              letterCase: 'asTyped',
              labelPosition: 'below',
              pageMarginMm: 10,
              attributionText: 'ARASAAC',
            }),
          },
        },
      ],
    });
    harness = await RouterTestingHarness.create();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('reorders, adds, and removes pages and autosaves changes', async () => {
    await harness.navigateByUrl('/stories/story-1/edit', StoryEditorPage);
    await harness.fixture.whenStable();

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const root = harness.routeNativeElement as HTMLElement;
    const textareas = () =>
      Array.from(root.querySelectorAll<HTMLTextAreaElement>('textarea')).map((el) => el.value);

    expect(textareas()).toEqual(['Перша сторінка.', 'Друга сторінка.', 'Третя сторінка.']);

    // Move page 2 up to page 1.
    root
      .querySelector<HTMLButtonElement>('button[aria-label="Перемістити сторінку 2 вище"]')
      ?.click();
    harness.detectChanges();
    expect(textareas()).toEqual(['Друга сторінка.', 'Перша сторінка.', 'Третя сторінка.']);

    // Add a new page at the end.
    root.querySelector<HTMLButtonElement>('.add-page-btn')?.click();
    harness.detectChanges();
    expect(textareas()).toEqual(['Друга сторінка.', 'Перша сторінка.', 'Третя сторінка.', '']);

    // Remove the 3rd page.
    root.querySelector<HTMLButtonElement>('button[aria-label="Видалити сторінку 3"]')?.click();
    harness.detectChanges();
    expect(textareas()).toEqual(['Друга сторінка.', 'Перша сторінка.', '']);

    // Debounced autosave persists the latest order.
    await vi.advanceTimersByTimeAsync(600);
    vi.useRealTimers();
    await harness.fixture.whenStable();
    expect(repo.save).toHaveBeenCalledTimes(1);
    expect(story.pages.map((p) => p.text)).toEqual(['Друга сторінка.', 'Перша сторінка.', '']);
  });

  it('says that an empty title is not saved, until the last one is back', async () => {
    await harness.navigateByUrl('/stories/story-1/edit', StoryEditorPage);
    await harness.fixture.whenStable();
    const root = harness.routeNativeElement as HTMLElement;
    const title = root.querySelector<HTMLInputElement>('#story-title')!;
    const before = title.value;
    title.value = '';
    title.dispatchEvent(new Event('input'));
    harness.detectChanges();
    expect(title.getAttribute('aria-invalid')).toBe('true');
    const note = root.querySelector('#' + title.getAttribute('aria-describedby'));
    expect(note?.textContent).toContain(`Поки що лишається «${before}».`);
    title.dispatchEvent(new Event('blur'));
    harness.detectChanges();
    expect(title.value).toBe(before);
    expect(root.querySelector('.title-note')).toBeNull();
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('guards leaving the editor when saving fails and lets the teacher stay', async () => {
    await harness.navigateByUrl('/stories/story-1/edit', StoryEditorPage);
    await harness.fixture.whenStable();

    const root = harness.routeNativeElement as HTMLElement;
    repo.save.mockRejectedValueOnce(new Error('disk full'));
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);

    const textarea = root.querySelector<HTMLTextAreaElement>('#page-text-0')!;
    textarea.value = 'Незбережений текст';
    textarea.dispatchEvent(new Event('input'));
    harness.detectChanges();

    const router = TestBed.inject(Router);
    const navigated = await router.navigateByUrl('/stories');
    expect(navigated).toBe(false);
    expect(confirmSpy).toHaveBeenCalledOnce();
    expect(router.url).toBe('/stories/story-1/edit');

    // Confirming allows navigation away.
    confirmSpy.mockReturnValue(true);
    repo.save.mockRejectedValueOnce(new Error('disk full'));
    const allowed = await router.navigateByUrl('/stories');
    expect(allowed).toBe(true);
  });

  it('sets maxlength for typing without silently truncating imported over-limit text and warns on the counter', async () => {
    const importedLong = 'а'.repeat(MAX_STORY_PAGE_TEXT_LENGTH + 30);
    story = {
      ...story,
      pages: [{ symbolIds: [soap.id], text: importedLong }, ...story.pages.slice(1)],
    };

    await harness.navigateByUrl('/stories/story-1/edit', StoryEditorPage);
    await harness.fixture.whenStable();

    const root = harness.routeNativeElement as HTMLElement;
    const textarea = root.querySelector<HTMLTextAreaElement>('#page-text-0')!;
    const counter = root.querySelector<HTMLElement>('.char-counter')!;
    expect(textarea.getAttribute('maxlength')).toBe(String(MAX_STORY_PAGE_TEXT_LENGTH));
    expect(counter.textContent?.trim()).toBe(
      `${MAX_STORY_PAGE_TEXT_LENGTH + 30} / ${MAX_STORY_PAGE_TEXT_LENGTH}`,
    );
    expect(counter.classList.contains('is-over-limit')).toBe(true);

    // Editing an imported over-limit page (e.g. removing one character) must not silently truncate to 280.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const edited = importedLong.slice(0, -1);
    textarea.value = edited;
    textarea.dispatchEvent(new Event('input'));
    harness.detectChanges();

    expect(counter.textContent?.trim()).toBe(
      `${MAX_STORY_PAGE_TEXT_LENGTH + 29} / ${MAX_STORY_PAGE_TEXT_LENGTH}`,
    );
    expect(counter.classList.contains('is-over-limit')).toBe(true);

    await vi.advanceTimersByTimeAsync(600);
    vi.useRealTimers();
    await harness.fixture.whenStable();
    expect(story.pages[0].text).toBe(edited);
  });

  it('enters conflict instead of overwriting remote changes when edited during a cross-tab reload', async () => {
    const page = await harness.navigateByUrl('/stories/story-1/edit', StoryEditorPage);
    await harness.fixture.whenStable();

    const remoteSymbol: SymbolRecord = {
      ...soap,
      id: 'arasaac:32650',
      sourceId: '32650',
      labelUk: 'кран',
    };
    let resolveRemoteSymbol!: (record: SymbolRecord | undefined) => void;
    library.get.mockImplementation((id) => {
      if (id === remoteSymbol.id) {
        return new Promise<SymbolRecord | undefined>((resolve) => {
          resolveRemoteSymbol = resolve;
        });
      }
      return Promise.resolve(id === soap.id ? soap : undefined);
    });

    // Another tab updates the story with a new symbol and bumps updatedAt.
    const remote: Story = {
      ...story,
      title: 'Версія з іншої вкладки',
      updatedAt: 50,
      pages: [{ symbolIds: [remoteSymbol.id], text: 'Віддалений текст.' }],
    };
    story = remote;
    repo.save.mockImplementation(async (changed, expectedUpdatedAt) => {
      if (expectedUpdatedAt !== story.updatedAt) throw new StoryConflictError();
      return (story = { ...changed, updatedAt: story.updatedAt + 1 });
    });

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    const check = page.session.checkForChanges();
    await Promise.resolve();
    await Promise.resolve();

    // User edits the old story while remote pictures are still resolving.
    const root = harness.routeNativeElement as HTMLElement;
    const titleInput = root.querySelector<HTMLInputElement>('#story-title')!;
    titleInput.value = 'Моя локальна правка';
    titleInput.dispatchEvent(new Event('input'));
    harness.detectChanges();

    // Now the remote symbol finishes loading.
    resolveRemoteSymbol(remoteSymbol);
    await check;
    await vi.advanceTimersByTimeAsync(1000);
    harness.detectChanges();

    // Remote revision must NOT have been overwritten; editor enters conflict with local draft intact.
    expect(story.title).toBe('Версія з іншої вкладки');
    expect(page.session.status()).toBe('conflict');
    expect(page.session.story()?.title).toBe('Моя локальна правка');
    expect(root.querySelector('.conflict')).not.toBeNull();
  });

  it('keeps unsaved status if conflict reload fails and transitions to deleted if the story was removed', async () => {
    const page = await harness.navigateByUrl('/stories/story-1/edit', StoryEditorPage);
    await harness.fixture.whenStable();

    const root = harness.routeNativeElement as HTMLElement;
    repo.save.mockRejectedValueOnce(new StoryConflictError());
    const textarea = root.querySelector<HTMLTextAreaElement>('#page-text-0')!;
    textarea.value = 'Локальний текст';
    textarea.dispatchEvent(new Event('input'));
    await page.session.flush();
    harness.detectChanges();

    expect(page.session.status()).toBe('conflict');
    expect(root.querySelector('.conflict')).not.toBeNull();

    // Reload fails -> status must remain unsaved ('conflict') and beforeunload still warns.
    repo.get.mockRejectedValueOnce(new Error('storage offline'));
    root.querySelector<HTMLButtonElement>('.conflict button')!.click();
    await harness.fixture.whenStable();
    harness.detectChanges();

    expect(page.session.status()).toBe('conflict');
    expect(root.querySelector('.status')?.textContent).toContain('Не збережено');
    const unloadDuringFailure = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(unloadDuringFailure);
    expect(unloadDuringFailure.defaultPrevented).toBe(true);

    // Story was deleted in another tab -> reload transitions cleanly into deleted() state.
    repo.get.mockResolvedValueOnce(undefined);
    root.querySelector<HTMLButtonElement>('.conflict button')!.click();
    await harness.fixture.whenStable();
    harness.detectChanges();

    expect(page.session.story()).toBeUndefined();
    expect(page.session.status()).toBe('saved');
    expect(root.querySelector('[role="alert"]')?.textContent).toContain('Цю історію видалено.');
    const unloadAfterDelete = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(unloadAfterDelete);
    expect(unloadAfterDelete.defaultPrevented).toBe(false);
  });
});
