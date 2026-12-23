import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { of } from 'rxjs';
import { routes } from '../../app.routes';
import type { Story } from '../../core/models';
import { ChildProfileRepository } from '../../core/services/child-profile-repository';
import { DictionaryAudioService } from '../../core/services/dictionary-audio.service';
import { RecordingRepository } from '../../core/services/recording-repository';
import { StoryRepository } from '../../core/services/story-repository';
import { SymbolLibraryService } from '../../core/services/symbol-library.service';
import { UkSpeechService } from '../../core/services/uk-speech.service';
import { KidSession } from '../kid-home/kid-session';
import { StoryReaderPage } from './story-reader-page';

describe('StoryReaderPage read-aloud', () => {
  const clip = new Blob(['voice'], { type: 'audio/webm' });
  let harness: RouterTestingHarness;
  let root: HTMLElement;
  let speak: ReturnType<typeof vi.spyOn>;
  let stop: ReturnType<typeof vi.spyOn>;
  let story: Story;

  const makeStory = (patch: Partial<Story> = {}): Story => ({
    id: 'story-voice',
    title: 'Я мию руки',
    createdAt: 1,
    updatedAt: 1,
    pages: [
      { symbolIds: [], text: 'Я відкриваю воду.', recordingId: 'clip-1' },
      { symbolIds: [], text: 'Я мию руки з милом.' },
      { symbolIds: [], text: '' },
    ],
    style: { fontSize: 'L', letterCase: 'upper', fontFamily: 'Nunito' },
    ...patch,
  });

  async function open(patch: Partial<Story> = {}, fromKid = false) {
    story = makeStory(patch);
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes),
        { provide: StoryRepository, useValue: { stories: of([story]), get: async () => story } },
        {
          provide: SymbolLibraryService,
          useValue: {
            get: async () => undefined,
            acquireObjectUrl: () => '',
            releaseObjectUrl: () => undefined,
          },
        },
        { provide: ChildProfileRepository, useValue: { profiles: of([]) } },
        {
          provide: RecordingRepository,
          useValue: { blobs: vi.fn(async (ids: string[]) => new Map(ids.map((id) => [id, clip]))) },
        },
      ],
    });
    harness = await RouterTestingHarness.create();
    if (fromKid) TestBed.inject(KidSession).start();
    await harness.navigateByUrl(
      '/stories/story-voice/read' + (fromKid ? '?from=kid' : ''),
      StoryReaderPage,
    );
    await harness.fixture.whenStable();
    harness.detectChanges();
    root = harness.routeNativeElement as HTMLElement;
  }

  const readButton = () => root.querySelector<HTMLButtonElement>('.read-btn');
  const next = async () => {
    root.querySelector<HTMLButtonElement>('.nav-btn--next')!.click();
    harness.detectChanges();
    await harness.fixture.whenStable();
    harness.detectChanges();
  };

  beforeEach(() => {
    speak = vi.spyOn(UkSpeechService.prototype, 'speak').mockImplementation(() => undefined);
    stop = vi.spyOn(UkSpeechService.prototype, 'stop').mockImplementation(() => undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  it('shows a labelled «Прочитати сторінку» button that reads the page text and its recording', async () => {
    await open();
    const button = readButton()!;
    expect(button.textContent).toContain('Прочитати сторінку');
    expect(button.getAttribute('aria-label')).toBe('Прочитати сторінку 1 вголос');
    expect(button.type).toBe('button');
    // Nothing is read until the button is pressed (auto-read is off by default).
    expect(speak).not.toHaveBeenCalled();
    button.click();
    expect(speak).toHaveBeenCalledOnce();
    const request = speak.mock.calls[0][0] as { text: string; recording: Blob | Promise<Blob> };
    // The device and the dictionary read the text as typed, not the upper-cased display copy.
    expect(request.text).toBe('Я відкриваю воду.');
    expect(await request.recording).toBe(clip);
  });

  it('reads the text without a recording on a page that has none', async () => {
    await open();
    await next();
    readButton()!.click();
    expect(speak).toHaveBeenLastCalledWith({ text: 'Я мию руки з милом.', recording: undefined });
    expect(readButton()!.getAttribute('aria-label')).toBe('Прочитати сторінку 2 вголос');
  });

  it('has no read button on a page without text or recording', async () => {
    await open();
    await next();
    await next();
    expect(root.querySelector('.page-sentence')).toBeNull();
    expect(readButton()).toBeNull();
  });

  it('does not read pages by itself unless the story asks for it, and stops on every page turn', async () => {
    await open();
    stop.mockClear();
    await next();
    expect(speak).not.toHaveBeenCalled();
    expect(stop).toHaveBeenCalled();
  });

  it('with auto-read on, reads the first page and every page that is turned to', async () => {
    await open({ autoRead: true });
    expect(speak).toHaveBeenCalledTimes(1);
    expect((speak.mock.calls[0][0] as { text: string }).text).toBe('Я відкриваю воду.');
    await next();
    expect(speak).toHaveBeenCalledTimes(2);
    expect(speak).toHaveBeenLastCalledWith({ text: 'Я мию руки з милом.', recording: undefined });
    root.querySelector<HTMLButtonElement>('.nav-btn--prev')!.click();
    harness.detectChanges();
    await harness.fixture.whenStable();
    expect(speak).toHaveBeenCalledTimes(3);
  });

  it('stops the speech before reading the next page and when the story ends', async () => {
    await open({ autoRead: true });
    const order: string[] = [];
    stop.mockImplementation(() => void order.push('stop'));
    speak.mockImplementation(() => void order.push('speak'));
    await next();
    expect(order).toEqual(['stop', 'speak']);
    order.length = 0;
    await next();
    await next();
    // The last page is empty: it is not read, and the end screen reads nothing.
    expect(root.querySelector('#story-done-title')).not.toBeNull();
    expect(order.at(-1)).toBe('stop');
    expect(order).not.toContain('speak');
  });

  it('can mute automatic speech in show mode without replaying on unmute or a same-page tap', async () => {
    await open({ autoRead: true });
    const mute = root.querySelector<HTMLButtonElement>('[aria-label="Вимкнути озвучення"]')!;
    stop.mockClear();
    mute.click();
    harness.detectChanges();
    expect(stop).toHaveBeenCalledOnce();
    expect(readButton()?.disabled).toBe(true);
    await next();
    expect(speak).toHaveBeenCalledOnce();
    mute.click();
    harness.detectChanges();
    root.querySelector<HTMLButtonElement>('.dot-btn.is-active')!.click();
    harness.detectChanges();
    expect(speak).toHaveBeenCalledOnce();
    readButton()!.click();
    expect(speak).toHaveBeenCalledTimes(2);
  });

  it('stops on pagehide even when browser history keeps the reader alive', async () => {
    await open({ autoRead: true });
    stop.mockClear();
    window.dispatchEvent(new Event('pagehide'));
    expect(stop).toHaveBeenCalledOnce();
  });

  it('does not turn the page and double-speak on a drag across the read button', async () => {
    await open({ autoRead: true });
    const button = readButton()!;
    for (const [type, clientX] of [
      ['pointerdown', 200],
      ['pointerup', 100],
    ] as const) {
      button.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, clientX }));
    }
    button.click();
    harness.detectChanges();
    expect(speak).toHaveBeenCalledTimes(2);
    expect(readButton()?.getAttribute('aria-label')).toBe('Прочитати сторінку 1 вголос');
  });

  it('stops immediately on show-mode exit and returns to the locked child screen', async () => {
    await open({ autoRead: true }, true);
    const session = TestBed.inject(KidSession);
    try {
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      expect(speak).toHaveBeenCalledOnce();
      stop.mockClear();
      root.querySelector('dialog')!.dispatchEvent(new Event('cancel', { cancelable: true }));
      expect(stop).toHaveBeenCalledBefore(navigate);
      expect(navigate).toHaveBeenCalledWith(['/kid'], {
        queryParams: {},
        replaceUrl: true,
      });
      expect(session.active()).toBe(true);
    } finally {
      session.end();
    }
  });

  it('stops the speech when the reader is left', async () => {
    await open();
    readButton()!.click();
    stop.mockClear();
    harness.fixture.destroy();
    expect(stop).toHaveBeenCalled();
  });

  it('shows silence only after dictionary fallback fails, without replaying on status changes', async () => {
    await open({ autoRead: true });
    const speech = harness.routeDebugElement!.injector.get(UkSpeechService);
    const dictionary = TestBed.inject(DictionaryAudioService);
    vi.spyOn(dictionary, 'urlFor').mockReturnValue('audio/uk/word.mp3');
    speech.unavailable.set(true);
    await next();
    expect(root.querySelector('.muted-note')).toBeNull();
    speech.usingDevice.set(true);
    harness.detectChanges();
    expect(root.querySelector('.muted-note')).not.toBeNull();
    expect(speak).toHaveBeenCalledTimes(2);
  });

  it('shows «без звуку» when speech is unavailable, but not on a page with a recording', async () => {
    await open();
    const speech = harness.routeDebugElement!.injector.get(UkSpeechService);
    speech.unavailable.set(true);
    harness.detectChanges();
    expect(root.querySelector('.read-aloud [role="status"]')).toBeNull();
    await next();
    harness.detectChanges();
    expect(root.querySelector('.read-aloud [role="status"]')?.textContent?.trim()).toBe(
      'без звуку',
    );
    // The button stays usable, as on talk boards.
    expect(readButton()!.disabled).toBe(false);
  });
});
