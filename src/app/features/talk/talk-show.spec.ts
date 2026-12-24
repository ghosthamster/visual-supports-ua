import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RecordingRepository } from '../../core/services/recording-repository';
import { SpeechRequest, UkSpeechService } from '../../core/services/uk-speech.service';
import { VoicePrefetch } from '../../core/services/voice-prefetch.service';
import type { TalkBoard } from '../../core/talk-board';
import { button } from '../library/test-controls';
import { TalkShow } from './talk-show';

const board: TalkBoard = {
  id: 'talk-1',
  title: 'Слова',
  size: '2×2',
  cells: [
    { symbolId: 'arasaac:1', label: 'я', recordingId: 'rec-1' },
    { symbolId: 'arasaac:2', label: 'хочу' },
    { symbolId: 'photo:gone', label: 'пити' },
    null,
  ],
  sound: true,
  sentence: true,
  createdAt: 1,
  updatedAt: 1,
};

describe('TalkShow sentence', () => {
  afterEach(() => vi.restoreAllMocks());

  const silentWords = signal<string[]>([]);

  const keep = vi.fn<(texts: readonly string[]) => void>();

  async function setup(clips = [['rec-1', new Blob(['mine'])]] as [string, Blob][]) {
    keep.mockClear();
    silentWords.set([]);
    const speech = {
      speak: vi.fn<(request: string | SpeechRequest) => void>(),
      stop: vi.fn(),
      setEnabled: vi.fn(),
      silent: vi.fn((texts: readonly string[]) =>
        texts.filter((text) => silentWords().includes(text)),
      ),
    };
    const clip = clips[0]?.[1];
    TestBed.configureTestingModule({
      providers: [
        {
          provide: RecordingRepository,
          useValue: { blobs: async () => new Map(clips) },
        },
        { provide: VoicePrefetch, useValue: { keep } },
      ],
    });
    TestBed.overrideComponent(TalkShow, {
      set: { providers: [{ provide: UkSpeechService, useValue: speech }] },
    });
    const fixture = TestBed.createComponent(TalkShow);
    fixture.componentRef.setInput('board', board);
    fixture.componentRef.setInput(
      'images',
      new Map([
        ['arasaac:1', 'blob:one'],
        ['arasaac:2', 'blob:two'],
      ]),
    );
    await fixture.whenStable();
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const tile = (label: string) =>
      root.querySelector<HTMLButtonElement>(`app-symbol-card button[aria-label="${label}"]`)!;
    const tap = async (label: string) => {
      tile(label).click();
      fixture.detectChanges();
      await fixture.whenStable();
    };
    return { speech, clip, root, tap, fixture };
  }

  it('fetches the ready voices of the words, but not of a recorded one', async () => {
    const { fixture } = await setup();
    expect(new Set(keep.mock.calls.flat(2))).toEqual(new Set(['хочу', 'пити']));
    keep.mockClear();
    fixture.componentRef.setInput('board', {
      ...board,
      sound: false,
      cells: [{ symbolId: 'arasaac:3', label: 'ще' }],
    });
    await fixture.whenStable();
    expect(keep).not.toHaveBeenCalled();
  });

  it('fetches the ready voice of a word whose recording is gone from the device', async () => {
    await setup([]);
    expect(keep.mock.calls.at(-1)![0]).toEqual(['я', 'хочу', 'пити']);
  });

  it('says the sentence word by word, each with its recording or voice file', async () => {
    const { speech, clip, root, fixture, tap } = await setup();
    await tap('я');
    await tap('хочу');
    await tap('пити');
    speech.speak.mockClear();
    button(root, 'Сказати').click();
    fixture.detectChanges();

    expect(speech.speak).toHaveBeenCalledOnce();
    const request = speech.speak.mock.calls[0][0] as SpeechRequest;
    expect(request.text).toBe('я хочу пити');
    expect(request.segments).toBeUndefined();
    expect(request.parts?.map((part) => part.text)).toEqual(['я', 'хочу', 'пити']);
    expect(request.parts?.[0].recording).toBe(clip);
    expect(request.parts?.[1].recording).toBeUndefined();
    expect(request.parts?.[2].recording).toBeUndefined();
  });

  it('still says a single tapped word with its own recording, and stops on erase', async () => {
    const { speech, clip, root, fixture, tap } = await setup();
    await tap('я');
    expect(speech.speak).toHaveBeenLastCalledWith({ text: 'я', recording: clip });
    await tap('хочу');
    speech.stop.mockClear();
    button(root, 'Стерти останнє').click();
    fixture.detectChanges();
    expect(speech.stop).toHaveBeenCalledOnce();
    expect(root.querySelector('output')?.textContent).toBe('я');
    button(root, 'Стерти').click();
    fixture.detectChanges();
    expect(speech.stop).toHaveBeenCalledTimes(2);
    expect(root.querySelector('output')?.textContent?.trim()).toBe('');
  });

  it('erases once for a burst of taps, brings the sentence back, and forgets it at the next word', async () => {
    const { speech, root, fixture, tap } = await setup();
    await tap('я');
    await tap('хочу');
    const text = () => root.querySelector('output')?.textContent?.trim();
    const erase = [...root.querySelectorAll<HTMLButtonElement>('.actions button')].at(-1)!;
    const press = (detail: number) => {
      erase.dispatchEvent(new MouseEvent('click', { detail, bubbles: true }));
      fixture.detectChanges();
    };
    speech.stop.mockClear();
    press(1);
    press(2);
    expect(text()).toBe('');
    expect(speech.stop).toHaveBeenCalledOnce();
    expect(erase.textContent?.trim()).toBe('Повернути');
    expect(erase.disabled).toBe(false);
    expect(root.querySelector('.sr-only')?.textContent).toBe(
      'Речення стерто. Його можна повернути.',
    );
    // From the keyboard the next press is meant.
    press(0);
    expect(text()).toBe('я хочу');
    expect(root.querySelector('.sr-only')?.textContent).toBe('');
    press(0);
    await tap('пити');
    expect(text()).toBe('пити');
    expect(erase.textContent?.trim()).toBe('Стерти');
  });

  it('names only the words that have neither a recording nor a voice', async () => {
    const { root, fixture } = await setup();
    const note = () => root.querySelector('.strip small[role="status"]')?.textContent?.trim();
    expect(note()).toBeUndefined();
    // «я» has the teacher's recording, whatever the device can do.
    silentWords.set(['я', 'пити']);
    fixture.detectChanges();
    expect(note()).toBe('Без звуку: «пити»');
    fixture.componentRef.setInput('board', { ...board, sound: false });
    fixture.detectChanges();
    expect(note()).toBeUndefined();
  });

  it('shows each word with its picture, and the plain text for a screen reader', async () => {
    const { root, tap } = await setup();
    await tap('я');
    await tap('хочу');
    await tap('пити');
    const output = root.querySelector('output')!;
    expect(output.getAttribute('aria-label')).toBe('Слова');
    expect(output.textContent).toBe('я хочу пити');
    const words = Array.from(output.querySelectorAll('.word'));
    expect(words.map((word) => word.querySelector('img')?.getAttribute('src') ?? null)).toEqual([
      'blob:one',
      'blob:two',
      null,
    ]);
    expect(output.querySelectorAll('img[alt=""]')).toHaveLength(2);
  });
});
