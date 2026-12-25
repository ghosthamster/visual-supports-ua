import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { BehaviorSubject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SymbolRecord } from '../../core/models';
import { RecordingRepository } from '../../core/services/recording-repository';
import { SymbolLibraryService } from '../../core/services/symbol-library.service';
import { TalkBoardRepository } from '../../core/services/talk-board-repository';
import { type SpeechRequest, UkSpeechService } from '../../core/services/uk-speech.service';
import { VoicePrefetch } from '../../core/services/voice-prefetch.service';
import type { TalkBoard } from '../../core/talk-board';
import { type KidTileConfig, createTalkTile } from '../kid-home/kid-home-config';
import { KidHomeStore } from '../kid-home/kid-home-store';
import { KidSession } from '../kid-home/kid-session';
import { button } from '../library/test-controls';
import { TalkBoardsShow } from './talk-boards-show';

const board = (id: string, title: string, word: string, more: Partial<TalkBoard> = {}) =>
  ({
    id,
    title,
    size: '2×2',
    cells: [{ symbolId: `arasaac:${id}`, label: word, recordingId: `rec-${id}` }, null, null, null],
    sound: true,
    sentence: true,
    createdAt: 1,
    updatedAt: 1,
    ...more,
  }) satisfies TalkBoard;

const core = board('core', 'Базові слова', 'я хочу', { createdAt: 2 });
const food = board('food', 'Їжа', 'яблуко', { createdAt: 3 });
const single = board('single', 'Ігри', 'мʼяч', { createdAt: 1, sentence: false });
const empty = board('empty', 'Нова дошка', '', { cells: [null, null, null, null] });

/** A promise the test settles itself. */
interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
}
function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  return { promise: new Promise<T>((done) => (resolve = done)), resolve };
}

describe('TalkBoardsShow', () => {
  beforeEach(() => {
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
      this.open = true;
    };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
      this.open = false;
    };
  });
  afterEach(() => vi.restoreAllMocks());

  async function setup(
    stored: TalkBoard[],
    {
      kid = false,
      tiles = [] as KidTileConfig[],
      first = core,
      reading = undefined as Deferred<void> | undefined,
    } = {},
  ) {
    const boards = new BehaviorSubject(stored);
    const pictures = vi.fn(async ({ cells }: TalkBoard) => {
      const id = cells[0]!.symbolId;
      return new Map([[id, { id, imageBlob: new Blob(['x']) } as SymbolRecord]]);
    });
    const release = vi.fn();
    // The service belongs to the show itself, so only its class can be replaced from here.
    const speak = vi.spyOn(UkSpeechService.prototype, 'speak').mockReturnValue(undefined as never);
    const setEnabled = vi.spyOn(UkSpeechService.prototype, 'setEnabled');
    const clips = new Map(stored.map(({ id }) => [`rec-${id}`, new Blob([id])]));
    TestBed.configureTestingModule({
      providers: [
        { provide: TalkBoardRepository, useValue: { boards, pictures } },
        {
          provide: SymbolLibraryService,
          useValue: {
            get: async () => undefined,
            acquireObjectUrl: ({ id }: SymbolRecord) => `blob:${id}`,
            releaseObjectUrl: release,
          },
        },
        {
          provide: RecordingRepository,
          useValue: {
            blobs: async (ids: string[]) => {
              await reading?.promise;
              return new Map(ids.map((id) => [id, clips.get(id)!]));
            },
          },
        },
        { provide: VoicePrefetch, useValue: { keep: vi.fn() } },
        { provide: KidSession, useValue: { active: signal(kid) } },
        { provide: KidHomeStore, useValue: { tiles: signal(tiles) } },
      ],
    });
    const fixture = TestBed.createComponent(TalkBoardsShow);
    fixture.componentRef.setInput('board', first);
    fixture.componentRef.setInput('images', new Map([[`arasaac:${first.id}`, 'blob:first']]));
    const soundChange = vi.fn();
    fixture.componentInstance.soundChange.subscribe(soundChange);
    await fixture.whenStable();
    const root: HTMLElement = fixture.nativeElement;
    document.body.append(root);
    const opener = () => root.querySelector<HTMLButtonElement>('.switch');
    const picker = root.querySelector<HTMLDialogElement>('app-talk-board-picker dialog')!;
    const choices = () => [...picker.querySelectorAll<HTMLButtonElement>('.board')];
    const titles = () => choices().map((choice) => choice.textContent!.trim());
    const goTo = async (title: string) => {
      opener()!.click();
      choices()
        .find((choice) => choice.textContent!.trim() === title)!
        .click();
      await fixture.whenStable();
      await fixture.whenStable();
    };
    const tap = async (label: string) => {
      root.querySelector<HTMLButtonElement>(`.grid button[aria-label="${label}"]`)!.click();
      await fixture.whenStable();
    };
    const words = () => root.querySelector('output')!.textContent!.trim();
    return {
      boards,
      choices,
      clips,
      fixture,
      goTo,
      opener,
      picker,
      pictures,
      release,
      root,
      setEnabled,
      soundChange,
      speak,
      tap,
      titles,
      words,
    };
  }

  it('offers nothing when there is no other board with words', async () => {
    const { opener, boards, fixture } = await setup([core, empty]);
    expect(opener()).toBeNull();
    boards.next([core, empty, food]);
    await fixture.whenStable();
    expect(opener()).not.toBeNull();
  });

  it('lists the boards in a steady order and marks the open one', async () => {
    const { opener, titles, choices, goTo } = await setup([food, core, single]);
    opener()!.click();
    const open = () =>
      choices().flatMap((choice, i) => (choice.getAttribute('aria-current') ? [titles()[i]] : []));
    expect(titles()).toEqual(['Ігри', 'Базові слова', 'Їжа']);
    expect(open()).toEqual(['Базові слова']);
    expect(document.activeElement?.textContent?.trim()).toBe('Базові слова');
    // A long press on a picture must not offer the browser's menu, which leads out of the app.
    const press = new Event('contextmenu', { bubbles: true, cancelable: true });
    choices()[0].querySelector('.picture')!.dispatchEvent(press);
    expect(press.defaultPrevented).toBe(true);
    await goTo('Їжа');
    opener()!.click();
    expect(titles()).toEqual(['Ігри', 'Базові слова', 'Їжа']);
    expect(open()).toEqual(['Їжа']);
  });

  it('keeps the sentence, with the picture and the recording of each word', async () => {
    const { goTo, tap, words, root, speak, clips, picker, release, fixture } = await setup([
      core,
      food,
    ]);
    await tap('я хочу');
    await goTo('Їжа');
    expect(picker.open).toBe(false);
    expect(document.activeElement?.getAttribute('aria-label')).toBe('яблуко');
    expect(words()).toBe('я хочу');
    // The place of «я хочу» holds another word here.
    expect(root.querySelector('.grid .active')).toBeNull();
    await tap('яблуко');
    expect(words()).toBe('я хочу яблуко');
    const images = [...root.querySelectorAll('output img')].map((img) => img.getAttribute('src'));
    expect(images).toEqual(['blob:first', 'blob:arasaac:food']);
    button(root, 'Сказати').click();
    const { parts } = speak.mock.lastCall![0] as SpeechRequest;
    expect(parts?.map(({ text }) => text)).toEqual(['я хочу', 'яблуко']);
    expect(await parts![0].recording).toBe(clips.get('rec-core'));
    expect(await parts![1].recording).toBe(clips.get('rec-food'));
    fixture.destroy();
    expect(release.mock.calls).toEqual([['arasaac:food']]);
  });

  it('holds the sentence back on a board without a strip, and shows it on the next one', async () => {
    const { goTo, tap, words, root } = await setup([core, food, single]);
    await tap('я хочу');
    await goTo('Ігри');
    expect(words()).toBe('');
    expect(root.querySelector('.actions')).toBeNull();
    await tap('мʼяч');
    expect(words()).toBe('мʼяч');
    await goTo('Їжа');
    expect(words()).toBe('я хочу');
    await goTo('Ігри');
    expect(words()).toBe('');
  });

  it('gives a child only the boards on the child screen, in its order', async () => {
    const tiles = [createTalkTile('food'), createTalkTile('core'), createTalkTile('deleted')];
    const { opener, titles } = await setup([core, food, single], { kid: true, tiles });
    opener()!.click();
    expect(titles()).toEqual(['Їжа', 'Базові слова']);
  });

  it('gives a child no switch when only this board is on the child screen', async () => {
    const tiles = [createTalkTile('core')];
    const { opener } = await setup([core, food], { kid: true, tiles });
    expect(opener()).toBeNull();
  });

  it('keeps the way back when the boards are deleted meanwhile', async () => {
    const { boards, fixture, goTo, opener, titles, tap, words } = await setup([core, food]);
    await goTo('Їжа');
    boards.next([]);
    await fixture.whenStable();
    await tap('яблуко');
    opener()!.click();
    expect(titles()).toEqual(['Базові слова']);
    await goTo('Базові слова');
    expect(words()).toBe('яблуко');
    expect(opener()).toBeNull();
  });

  it('stays and says so when a board cannot be read', async () => {
    const { goTo, picker, pictures, root } = await setup([core, food]);
    pictures.mockRejectedValueOnce(new Error('closed'));
    await goTo('Їжа');
    expect(picker.open).toBe(true);
    expect(picker.querySelector('[role=alert]')?.textContent).toBe('Не вдалося відкрити дошку.');
    expect(root.querySelector('.grid button')?.getAttribute('aria-label')).toBe('я хочу');
  });

  it('goes to the last board chosen, and to none once the list is closed', async () => {
    const { goTo, choices, opener, picker, pictures, root, fixture } = await setup([
      core,
      food,
      single,
    ]);
    const shown = () => root.querySelector('.grid button')?.getAttribute('aria-label');
    const slow = () => {
      const { promise, resolve } = deferred<Map<string, SymbolRecord>>();
      pictures.mockReturnValueOnce(promise);
      return () => resolve(new Map());
    };
    const finishFood = slow();
    await goTo('Їжа');
    choices()[0].click();
    await fixture.whenStable();
    finishFood();
    await fixture.whenStable();
    expect(shown()).toBe('мʼяч');
    expect(picker.open).toBe(false);

    const finishLater = slow();
    await goTo('Їжа');
    expect(opener()).not.toBeNull();
    picker.close();
    picker.dispatchEvent(new Event('close'));
    finishLater();
    await fixture.whenStable();
    expect(shown()).toBe('мʼяч');
  });

  it('keeps a recording that was still being read when the child went on', async () => {
    const reading = deferred<void>();
    const { goTo, tap, root, speak, clips } = await setup([core, food], { reading });
    await tap('я хочу');
    await goTo('Їжа');
    reading.resolve();
    button(root, 'Сказати').click();
    const { parts } = speak.mock.lastCall![0] as SpeechRequest;
    expect(await parts![0].recording).toBe(clips.get('rec-core'));
  });

  it('keeps the sound off on the next boards; only the first board stores it', async () => {
    const { goTo, root, soundChange, setEnabled } = await setup([core, food]);
    const sound = root.querySelector<HTMLButtonElement>('.corner-btn--sound')!;
    await goTo('Їжа');
    sound.click();
    expect(soundChange).not.toHaveBeenCalled();
    await goTo('Базові слова');
    expect(sound.getAttribute('aria-pressed')).toBe('false');
    expect(setEnabled).toHaveBeenLastCalledWith(false);
    sound.click();
    expect(soundChange.mock.calls).toEqual([[true]]);
  });
});
