import { TestBed } from '@angular/core/testing';
import { DictionaryAudioService } from './dictionary-audio.service';
import {
  VOICE_PREFETCH_CONCURRENCY,
  VOICE_PREFETCH_TRIES,
  VoicePrefetch,
} from './voice-prefetch.service';

const FILES: Record<string, string> = {
  вода: 'v1.mp3',
  "м'яч": 'v2.mp3',
  суп: 'v3.mp3',
  каша: 'v4.mp3',
  хліб: 'v5.mp3',
  водичка: 'v1.mp3',
};
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('VoicePrefetch', () => {
  let worker: EventTarget & { controller: object | null };
  let online: boolean;
  let requested: string[];
  let waiting: ((response: Response) => void)[];
  const load = vi.fn(async () => undefined);
  const audio = () => new Response(new Uint8Array([1, 2]), { status: 200 });

  beforeEach(() => {
    worker = Object.assign(new EventTarget(), { controller: {} });
    online = true;
    requested = [];
    waiting = [];
    load.mockClear();
    Object.defineProperty(navigator, 'serviceWorker', { value: worker, configurable: true });
    vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online);
    vi.stubGlobal('fetch', (url: URL) => {
      requested.push(url.pathname.split('/').pop()!);
      return new Promise<Response>((resolve) => waiting.push(resolve));
    });
    TestBed.configureTestingModule({
      providers: [
        {
          provide: DictionaryAudioService,
          useValue: { ready: true, load, fileFor: (text: string) => FILES[text] },
        },
      ],
    });
  });
  afterEach(() => {
    Reflect.deleteProperty(navigator, 'serviceWorker');
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  /** Answers everything asked for, until nothing more is asked. */
  async function answer(respond: () => Response = audio) {
    await flush();
    while (waiting.length) {
      for (const resolve of waiting.splice(0)) resolve(respond());
      await flush();
    }
  }

  it('fetches the file of each word once, a few at a time', async () => {
    const voices = TestBed.inject(VoicePrefetch);
    voices.keep(['Вода', 'м’яч', 'вода ', 'водичка', 'немає файлу', 'суп', '']);
    await flush();
    expect(requested).toHaveLength(VOICE_PREFETCH_CONCURRENCY);
    voices.keep(['вода', 'каша']);
    await answer();
    expect(requested).toEqual(['v1.mp3', 'v2.mp3', 'v3.mp3', 'v4.mp3']);
    voices.keep(['вода', 'каша', 'хліб']);
    await answer();
    expect(requested).toEqual(['v1.mp3', 'v2.mp3', 'v3.mp3', 'v4.mp3', 'v5.mp3']);
  });

  it('waits for a service worker: without one nothing would be stored', async () => {
    worker.controller = null;
    TestBed.inject(VoicePrefetch).keep(['вода']);
    await answer();
    expect(requested).toEqual([]);
    expect(load).not.toHaveBeenCalled();
    worker.controller = {};
    worker.dispatchEvent(new Event('controllerchange'));
    await answer();
    expect(requested).toEqual(['v1.mp3']);
  });

  it('waits for the network', async () => {
    online = false;
    TestBed.inject(VoicePrefetch).keep(['вода']);
    await answer();
    expect(requested).toEqual([]);
    online = true;
    window.dispatchEvent(new Event('online'));
    await answer();
    expect(requested).toEqual(['v1.mp3']);
  });

  it('fetches nothing ahead while the device saves data', async () => {
    const connection = { saveData: true };
    Object.defineProperty(navigator, 'connection', { value: connection, configurable: true });
    try {
      const voices = TestBed.inject(VoicePrefetch);
      voices.keep(['вода']);
      await answer();
      expect(requested).toEqual([]);
      connection.saveData = false;
      voices.keep(['суп']);
      await answer();
      expect(requested).toEqual(['v1.mp3', 'v3.mp3']);
    } finally {
      Reflect.deleteProperty(navigator, 'connection');
    }
  });

  it('tries a failed file again with the next call, but not for ever', async () => {
    const voices = TestBed.inject(VoicePrefetch);
    const missing = () => new Response(null, { status: 404 });
    for (let i = 0; i < VOICE_PREFETCH_TRIES + 2; i++) {
      voices.keep(['вода']);
      await answer(missing);
      expect(requested).toHaveLength(Math.min(i + 1, VOICE_PREFETCH_TRIES));
    }
    window.dispatchEvent(new Event('online'));
    voices.keep(['вода']);
    await answer();
    voices.keep(['вода']);
    await answer();
    expect(requested).toHaveLength(VOICE_PREFETCH_TRIES + 1);
  });
});
