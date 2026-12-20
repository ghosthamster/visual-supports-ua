import { TestBed } from '@angular/core/testing';
import {
  approximateVoiceMegabytes,
  hashText,
  VOICE_DOWNLOAD_CONCURRENCY,
  VOICE_FILE_TIMEOUT_MS,
  VOICE_OFFLINE_STORAGE_KEY,
  VoiceDownloadService,
} from './voice-download.service';

const names = (count: number) => Array.from({ length: count }, (_, i) => `f${i}.mp3`);
const manifestOf = (files: string[]) =>
  Object.fromEntries(files.map((file, i) => [`слово ${i}`, file]));
const audio = () =>
  new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'audio/mpeg' } });

interface Pending {
  file: string;
  signal?: AbortSignal | null;
  resolve: (response: Response) => void;
  reject: (error: unknown) => void;
}

function stubCaches(...versions: string[][]) {
  vi.stubGlobal('caches', {
    keys: async () => Object.keys(versions),
    open: async (name: string) => ({
      keys: async (url?: URL) =>
        url
          ? [{ url: url.href }]
          : versions[Number(name)].map((file) => ({
              url: new URL('audio/uk/' + file, document.baseURI).href,
            })),
    }),
  });
}

/** Answers the manifest at once; every voice file waits until the test settles it. */
function stubFetch(files: string[]) {
  stubCaches(files);
  const requested: string[] = [];
  const pending: Pending[] = [];
  let inFlight = 0;
  let peak = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn((input: URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('audio/manifest.json')) {
        return Promise.resolve(Response.json(manifestOf(files)));
      }
      if (url.endsWith('audio/size.json')) {
        return Promise.resolve(Response.json({ count: files.length, bytes: 29000000 }));
      }
      const file = url.slice(url.lastIndexOf('/') + 1);
      requested.push(file);
      inFlight++;
      peak = Math.max(peak, inFlight);
      return new Promise<Response>((resolve, reject) => {
        const settle = () => inFlight--;
        init?.signal?.addEventListener('abort', () => {
          settle();
          reject(new DOMException('aborted', 'AbortError'));
        });
        pending.push({
          file,
          signal: init?.signal,
          resolve: (response) => {
            settle();
            resolve(response);
          },
          reject: (error) => {
            settle();
            reject(error);
          },
        });
      });
    }),
  );
  return { requested, pending, peak: () => peak };
}

/** Lets promise callbacks and the service's workers run. */
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('VoiceDownloadService', () => {
  beforeEach(() => {
    localStorage.removeItem(VOICE_OFFLINE_STORAGE_KEY);
    Object.defineProperty(navigator, 'serviceWorker', {
      value: Object.assign(new EventTarget(), { controller: {} }),
      configurable: true,
    });
  });
  afterEach(() => {
    Reflect.deleteProperty(navigator, 'serviceWorker');
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  function create() {
    TestBed.resetTestingModule();
    return TestBed.inject(VoiceDownloadService);
  }

  /** Settles pending files with `respond` until the run is over. */
  async function drain(
    fetchStub: ReturnType<typeof stubFetch>,
    service: VoiceDownloadService,
    respond: (file: string) => Response = audio,
  ) {
    while (service.phase() === 'running') {
      await flush();
      for (const item of fetchStub.pending.splice(0)) item.resolve(respond(item.file));
    }
  }

  it('reads the manifest: unique, valid files only, and the count', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          Response.json({ а: 'one.mp3', б: 'one.mp3', в: 'two.mp3', г: '../evil.mp3', д: 5 }),
        ),
    );
    const service = create();
    await service.prepare();
    expect(service.total()).toBe(2);
    expect(service.manifestFailed()).toBe(false);
    expect(service.phase()).toBe('idle');
  });

  it('reports a manifest that cannot be read, and tries again on the next call', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(Response.json(manifestOf(names(3))));
    vi.stubGlobal('fetch', fetchMock);
    const service = create();
    await service.prepare();
    expect(service.manifestFailed()).toBe(true);
    expect(service.total()).toBe(0);
    await service.prepare();
    expect(service.manifestFailed()).toBe(false);
    expect(service.total()).toBe(3);
  });

  it('downloads nothing until start() is called', async () => {
    const fetchStub = stubFetch(names(5));
    const service = create();
    await service.prepare();
    await flush();
    expect(fetchStub.requested).toEqual([]);
    expect(service.saved()).toBe(0);
  });

  it('fetches every file, at most four at a time, and counts them', async () => {
    const files = names(11);
    const fetchStub = stubFetch(files);
    const service = create();
    const run = service.start();
    await flush();
    expect(service.phase()).toBe('running');
    expect(fetchStub.requested).toHaveLength(VOICE_DOWNLOAD_CONCURRENCY);
    await drain(fetchStub, service);
    await run;
    expect(fetchStub.peak()).toBe(VOICE_DOWNLOAD_CONCURRENCY);
    expect([...fetchStub.requested].sort()).toEqual([...files].sort());
    expect(service.saved()).toBe(11);
    expect(service.failed()).toBe(0);
    expect(service.phase()).toBe('finished');
  });

  it('uses the build size and shares one queue across concurrent starts and panel visits', async () => {
    const files = names(8);
    const fetchStub = stubFetch(files);
    const service = create();
    const runs = [service.start(), service.start()];
    await service.prepare();
    await flush();
    expect(service.megabytes()).toBe(29);
    expect(fetchStub.requested).toHaveLength(4);
    await drain(fetchStub, service);
    await Promise.all(runs);
    expect(fetchStub.requested).toEqual(files);
  });

  it('counts empty, partial and uncached network responses as failures', async () => {
    const files = names(4);
    const fetchStub = stubFetch(files);
    stubCaches(files.slice(0, 3));
    const service = create();
    const run = service.start();
    await flush();
    await drain(fetchStub, service, (file) => {
      if (file === 'f0.mp3') return new Response('');
      if (file === 'f1.mp3') return new Response('part', { status: 206 });
      return audio();
    });
    await run;
    expect(service.failed()).toBe(3);
    expect(service.saved()).toBe(1);
    expect(service.complete()).toBe(false);
    fetchStub.requested.length = 0;
    stubCaches(files);
    const retry = service.retryFailed();
    await flush();
    await drain(fetchStub, service);
    await retry;
    expect(fetchStub.requested.sort()).toEqual(['f0.mp3', 'f1.mp3', 'f3.mp3']);
    expect(service.complete()).toBe(true);
  });

  it('stops on request: aborts the fetches, counts no failure and starts no more files', async () => {
    const fetchStub = stubFetch(names(10));
    const service = create();
    const run = service.start();
    await flush();
    // Two files arrive, then the teacher presses «Зупинити».
    fetchStub.pending.splice(0, 2).forEach((item) => item.resolve(audio()));
    await flush();
    const inFlight = fetchStub.pending.slice();
    service.stop();
    await run;
    expect(inFlight.length).toBeGreaterThan(0);
    expect(inFlight.every((item) => item.signal?.aborted)).toBe(true);
    expect(service.phase()).toBe('stopped');
    expect(service.failed()).toBe(0);
    expect(service.complete()).toBe(false);
    const stored = service.saved();
    expect(stored).toBeGreaterThanOrEqual(2);
    const requestedWhenStopped = fetchStub.requested.length;
    await flush();
    expect(fetchStub.requested).toHaveLength(requestedWhenStopped);

    // Continuing skips what is already stored.
    fetchStub.pending.length = 0;
    fetchStub.requested.length = 0;
    const second = service.start();
    await flush();
    await drain(fetchStub, service);
    await second;
    expect(fetchStub.requested).toHaveLength(10 - stored);
    expect(service.saved()).toBe(10);
    expect(service.phase()).toBe('finished');
    expect(service.complete()).toBe(true);
  });

  it('a failed file does not stop the run; failures are counted', async () => {
    const files = names(8);
    const fetchStub = stubFetch(files);
    const service = create();
    const run = service.start();
    await flush();
    await drain(fetchStub, service, (file) => {
      if (file === 'f1.mp3') return new Response(null, { status: 404 });
      if (file === 'f4.mp3') {
        return new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } });
      }
      return audio();
    });
    await run;
    expect(service.phase()).toBe('finished');
    expect(service.saved()).toBe(6);
    expect(service.failed()).toBe(2);
    expect(service.complete()).toBe(false);
    expect(localStorage.getItem(VOICE_OFFLINE_STORAGE_KEY)).toBeNull();
  });

  it('counts a network error as a failure, not as a stop', async () => {
    const fetchStub = stubFetch(names(2));
    const service = create();
    const run = service.start();
    await flush();
    const [first, second] = fetchStub.pending.splice(0);
    first.resolve(audio());
    second.reject(new TypeError('Failed to fetch'));
    await run;
    expect(service.failed()).toBe(1);
    expect(service.saved()).toBe(1);
    expect(service.phase()).toBe('finished');
  });

  it('gives up on a file that hangs and carries on with the others', async () => {
    vi.useFakeTimers();
    const fetchStub = stubFetch(names(2));
    const service = create();
    const run = service.start();
    await vi.advanceTimersByTimeAsync(0);
    const [first, second] = fetchStub.pending.splice(0);
    second.resolve(audio());
    await vi.advanceTimersByTimeAsync(VOICE_FILE_TIMEOUT_MS + 1);
    await run;
    expect(first.signal?.aborted).toBe(true);
    expect(service.failed()).toBe(1);
    expect(service.saved()).toBe(1);
    expect(service.phase()).toBe('finished');
  });

  it('«Спробувати ще раз» fetches only the failed files, then marks the dictionary complete', async () => {
    const files = names(6);
    const fetchStub = stubFetch(files);
    const service = create();
    const run = service.start();
    await flush();
    await drain(fetchStub, service, (file) =>
      file === 'f2.mp3' || file === 'f5.mp3' ? new Response(null, { status: 500 }) : audio(),
    );
    await run;
    expect(service.failed()).toBe(2);

    fetchStub.requested.length = 0;
    const retry = service.retryFailed();
    await flush();
    await drain(fetchStub, service);
    await retry;
    expect([...fetchStub.requested].sort()).toEqual(['f2.mp3', 'f5.mp3']);
    expect(service.failed()).toBe(0);
    expect(service.saved()).toBe(6);
    expect(service.complete()).toBe(true);
  });

  it('retry that fails again keeps only the files that still fail', async () => {
    const fetchStub = stubFetch(names(3));
    const service = create();
    const run = service.start();
    await flush();
    await drain(fetchStub, service, (file) =>
      file === 'f0.mp3' || file === 'f1.mp3' ? new Response(null, { status: 500 }) : audio(),
    );
    await run;
    expect(service.failed()).toBe(2);
    const retry = service.retryFailed();
    await flush();
    await drain(fetchStub, service, (file) =>
      file === 'f1.mp3' ? new Response(null, { status: 500 }) : audio(),
    );
    await retry;
    expect(service.failed()).toBe(1);
    expect(service.saved()).toBe(2);
    expect(service.complete()).toBe(false);
  });

  describe('completion marker', () => {
    async function finishAll(files: string[]) {
      const fetchStub = stubFetch(files);
      const service = create();
      const run = service.start();
      await flush();
      await drain(fetchStub, service);
      await run;
      return service;
    }

    it('stores the file count and a hash, and is recognised on the next visit', async () => {
      const files = names(5);
      const first = await finishAll(files);
      expect(first.complete()).toBe(true);
      const marker = JSON.parse(localStorage.getItem(VOICE_OFFLINE_STORAGE_KEY)!);
      expect(marker.count).toBe(5);
      expect(typeof marker.hash).toBe('string');

      stubFetch(files);
      const later = create();
      await later.prepare();
      expect(later.complete()).toBe(true);
      expect(later.outdated()).toBe(false);
      expect(later.saved()).toBe(5);
    });

    it('does not reuse a marker after a partial cache copy during a worker update', async () => {
      const files = names(5);
      await finishAll(files);
      stubCaches(files, files.slice(0, 2));
      const later = create();
      await later.prepare();
      expect(later.complete()).toBe(false);
      expect(later.saved()).toBe(0);
    });

    it('rechecks every URL and clears stale success on a failed or stopped check', async () => {
      const files = names(5);
      const service = await finishAll(files);
      const fetchStub = stubFetch(files);
      const check = service.start();
      await flush();
      expect(service.saved()).toBe(0);
      expect(service.complete()).toBe(false);
      expect(localStorage.getItem(VOICE_OFFLINE_STORAGE_KEY)).toBeNull();
      await drain(fetchStub, service, (file) =>
        file === 'f2.mp3' ? new Response(null, { status: 500 }) : audio(),
      );
      await check;
      expect(fetchStub.requested).toEqual(files);
      expect(service.saved()).toBe(4);
      expect(service.failed()).toBe(1);
      expect(service.complete()).toBe(false);
      expect(localStorage.getItem(VOICE_OFFLINE_STORAGE_KEY)).toBeNull();

      await finishAll(files);
      const later = create();
      await later.prepare();
      expect(later.saved()).toBe(5);
      const stopped = later.start();
      await flush();
      expect(later.saved()).toBe(0);
      later.stop();
      await stopped;
      expect(later.complete()).toBe(false);
      expect(localStorage.getItem(VOICE_OFFLINE_STORAGE_KEY)).toBeNull();
    });

    it('is forgotten when the manifest changes, even with the same number of files', async () => {
      const files = names(5);
      await finishAll(files);

      stubFetch([...files.slice(0, 4), 'other.mp3']);
      const changed = create();
      await changed.prepare();
      expect(changed.total()).toBe(5);
      expect(changed.complete()).toBe(false);
      expect(changed.outdated()).toBe(true);
    });

    it('survives a manifest with the same files in another order', async () => {
      const files = names(5);
      await finishAll(files);
      stubFetch([...files].reverse());
      const later = create();
      await later.prepare();
      expect(later.complete()).toBe(true);
    });

    it('treats a corrupt marker as no marker', async () => {
      localStorage.setItem(VOICE_OFFLINE_STORAGE_KEY, '{not json');
      stubFetch(names(3));
      const service = create();
      await service.prepare();
      expect(service.complete()).toBe(false);
    });
  });

  describe('forgetDownload() while work is in flight', () => {
    /** Holds every Cache Storage listing until the test opens the gate. */
    function gateCaches() {
      const real = (globalThis as unknown as { caches: CacheStorage }).caches;
      let open!: () => void;
      const gate = new Promise<void>((resolve) => (open = resolve));
      vi.stubGlobal('caches', {
        keys: async () => {
          await gate;
          return real.keys();
        },
        open: (name: string) => real.open(name),
      });
      return open;
    }

    /** Answers every voice file that is waiting, until none is left. */
    async function answerAll(fetchStub: ReturnType<typeof stubFetch>) {
      for (let round = 0; round < 6; round++) {
        await flush();
        for (const item of fetchStub.pending.splice(0)) item.resolve(audio());
      }
    }

    it('a start still waiting for the manifest does not run after the reset', async () => {
      const files = names(3);
      stubCaches(files);
      let manifest!: () => void;
      const requested: string[] = [];
      vi.stubGlobal(
        'fetch',
        vi.fn((input: URL) => {
          const url = String(input);
          if (url.endsWith('audio/manifest.json')) {
            return new Promise<Response>((resolve) => {
              manifest = () => resolve(Response.json(manifestOf(files)));
            });
          }
          if (url.endsWith('audio/size.json')) return Promise.resolve(Response.json({}));
          requested.push(url);
          return Promise.resolve(audio());
        }),
      );
      const service = create();
      const run = service.start();
      await flush();

      service.forgetDownload();
      manifest();
      await run;
      await flush();

      expect(requested).toEqual([]);
      expect(service.phase()).toBe('idle');
      expect(service.saved()).toBe(0);
      expect(service.complete()).toBe(false);
      expect(localStorage.getItem(VOICE_OFFLINE_STORAGE_KEY)).toBeNull();
    });

    it('a download that is stopped by the reset leaves the service idle, with no marker', async () => {
      const fetchStub = stubFetch(names(4));
      const service = create();
      const run = service.start();
      await flush();
      expect(fetchStub.pending.length).toBeGreaterThan(0);

      service.forgetDownload();
      await run;
      await flush();

      expect(fetchStub.pending.every((item) => item.signal?.aborted)).toBe(true);
      expect(service.phase()).toBe('idle');
      expect(service.saved()).toBe(0);
      expect(service.complete()).toBe(false);
      expect(localStorage.getItem(VOICE_OFFLINE_STORAGE_KEY)).toBeNull();
    });

    it('a run that had fetched every file and was checking the cache writes no marker', async () => {
      const fetchStub = stubFetch(names(3));
      const openCaches = gateCaches();
      const service = create();
      const run = service.start();
      await answerAll(fetchStub);
      expect(service.saved()).toBe(3);

      service.forgetDownload();
      openCaches();
      await run;

      expect(service.phase()).toBe('idle');
      expect(service.saved()).toBe(0);
      expect(service.complete()).toBe(false);
      expect(localStorage.getItem(VOICE_OFFLINE_STORAGE_KEY)).toBeNull();
    });

    it('a new download started after the reset is not disturbed by the old one ending', async () => {
      const files = names(3);
      const fetchStub = stubFetch(files);
      const openCaches = gateCaches();
      const service = create();
      const old = service.start();
      await answerAll(fetchStub);

      service.forgetDownload();
      const fresh = service.start();
      await flush();
      expect(service.phase()).toBe('running');
      openCaches();
      await old;
      await flush();
      expect(service.phase()).toBe('running');

      await answerAll(fetchStub);
      await fresh;
      expect(service.phase()).toBe('finished');
      expect(service.saved()).toBe(3);
      expect(service.complete()).toBe(true);
      expect(localStorage.getItem(VOICE_OFFLINE_STORAGE_KEY)).not.toBeNull();
    });

    it('a stored marker that was being checked when the reset came is not applied', async () => {
      const files = names(4);
      const fetchStub = stubFetch(files);
      const first = create();
      const run = first.start();
      await flush();
      await drain(fetchStub, first);
      await run;
      expect(localStorage.getItem(VOICE_OFFLINE_STORAGE_KEY)).not.toBeNull();

      stubFetch(files);
      const openCaches = gateCaches();
      const later = create();
      const preparing = later.prepare();
      await flush();
      // «Видалити всі дані» clears the marker, then resets the service.
      localStorage.removeItem(VOICE_OFFLINE_STORAGE_KEY);
      later.forgetDownload();
      openCaches();
      await preparing;

      expect(later.complete()).toBe(false);
      expect(later.saved()).toBe(0);
      expect(later.outdated()).toBe(false);
    });
  });

  describe('environment', () => {
    afterEach(() => {
      Reflect.deleteProperty(navigator, 'serviceWorker');
      Reflect.deleteProperty(navigator, 'connection');
    });

    it('is not controlled without a service worker, and follows controllerchange', () => {
      const container = Object.assign(new EventTarget(), { controller: null as object | null });
      Object.defineProperty(navigator, 'serviceWorker', { value: container, configurable: true });
      const service = create();
      expect(service.controlled()).toBe(false);
      container.controller = {};
      container.dispatchEvent(new Event('controllerchange'));
      expect(service.controlled()).toBe(true);
    });

    it('fetches the manifest again under first control and stops if control is lost', async () => {
      const container = Object.assign(new EventTarget(), { controller: null as object | null });
      Object.defineProperty(navigator, 'serviceWorker', { value: container, configurable: true });
      const fetchStub = stubFetch(names(6));
      const service = create();
      await service.start();
      expect(fetchStub.requested).toEqual([]);
      container.controller = {};
      container.dispatchEvent(new Event('controllerchange'));
      await service.prepare();
      const manifestCalls = vi
        .mocked(fetch)
        .mock.calls.filter(([url]) => String(url).endsWith('audio/manifest.json'));
      expect(manifestCalls).toHaveLength(2);
      const run = service.start();
      await flush();
      expect(fetchStub.requested).toHaveLength(4);
      container.controller = null;
      container.dispatchEvent(new Event('controllerchange'));
      await run;
      expect(service.phase()).toBe('stopped');
      expect(fetchStub.pending.every((item) => item.signal?.aborted)).toBe(true);
      expect(service.complete()).toBe(false);
    });

    it('is not controlled when the browser has no service workers at all', () => {
      Reflect.deleteProperty(navigator, 'serviceWorker');
      expect(create().controlled()).toBe(false);
    });

    it('reports the save-data preference and its changes', () => {
      const connection = Object.assign(new EventTarget(), { saveData: true });
      Object.defineProperty(navigator, 'connection', { value: connection, configurable: true });
      const service = create();
      expect(service.saveData()).toBe(true);
      connection.saveData = false;
      connection.dispatchEvent(new Event('change'));
      expect(service.saveData()).toBe(false);
    });
  });
});

describe('voice download helpers', () => {
  it('hashes the same text the same way and different text differently', () => {
    expect(hashText('a.mp3\nb.mp3')).toBe(hashText('a.mp3\nb.mp3'));
    expect(hashText('a.mp3\nb.mp3')).not.toBe(hashText('a.mp3\nc.mp3'));
  });

  it('estimates the size in whole megabytes from the file count', () => {
    expect(approximateVoiceMegabytes(3595)).toBe(23);
    expect(approximateVoiceMegabytes(1)).toBe(1);
  });
});

describe('VoiceDownloadService for a few texts', () => {
  const dictionary = {
    допоможи: 'a.mp3',
    вода: 'b.mp3',
    "м'яка іграшка": 'c.mp3',
    'йти до школи': 'd.mp3',
  };
  const wanted = (files: string[]) =>
    files.map((file) => new URL('audio/uk/' + file, document.baseURI).href);
  /** The worker's cache holds the manifest and these files. */
  const cacheWith = (files: string[]) =>
    vi.stubGlobal('caches', {
      keys: async () => ['v1'],
      open: async () => ({
        keys: async (url?: URL) =>
          url ? [{ url: url.href }] : wanted(files).map((href) => ({ url: href })),
      }),
    });
  const fileRequests = vi.fn<(url: string) => void>();

  beforeEach(() => {
    localStorage.removeItem(VOICE_OFFLINE_STORAGE_KEY);
    Object.defineProperty(navigator, 'serviceWorker', {
      value: Object.assign(new EventTarget(), { controller: {} }),
      configurable: true,
    });
    fileRequests.mockReset();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: URL) => {
        const url = String(input);
        if (url.endsWith('audio/manifest.json')) return Response.json(dictionary);
        if (url.endsWith('audio/size.json')) return new Response('{}', { status: 404 });
        fileRequests(url.slice(url.lastIndexOf('/') + 1));
        return new Response(new Uint8Array([1, 2, 3]), {
          headers: { 'content-type': 'audio/mpeg' },
        });
      }),
    );
    cacheWith([]);
    TestBed.resetTestingModule();
  });
  afterEach(() => {
    Reflect.deleteProperty(navigator, 'serviceWorker');
    vi.unstubAllGlobals();
  });

  it('finds the file of each text the way the player does, and names the texts with none', async () => {
    const service = TestBed.inject(VoiceDownloadService);
    const found = await service.filesForTexts([
      'Допоможи',
      ' вода ',
      'вода',
      'М’яка  іграшка',
      'іти до школи',
      'щось нове',
    ]);
    expect(found).toEqual({ files: ['a.mp3', 'b.mp3', 'c.mp3', 'd.mp3'], unvoiced: ['щось нове'] });
  });

  it('answers undefined when the manifest cannot be read', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('nope', { status: 500 })),
    );
    expect(await TestBed.inject(VoiceDownloadService).filesForTexts(['вода'])).toBeUndefined();
  });

  it('reports which of the files the worker has not stored, from the keys alone', async () => {
    cacheWith(['a.mp3']);
    const service = TestBed.inject(VoiceDownloadService);
    expect(await service.missingOf(['a.mp3', 'b.mp3'])).toEqual({
      checked: true,
      missing: ['b.mp3'],
    });
    expect(fileRequests).not.toHaveBeenCalled();
  });

  it('cannot say anything for offline use when no worker controls the page', async () => {
    Object.defineProperty(navigator, 'serviceWorker', {
      value: Object.assign(new EventTarget(), { controller: null }),
      configurable: true,
    });
    const service = TestBed.inject(VoiceDownloadService);
    expect(await service.missingOf(['a.mp3'])).toEqual({ checked: false, missing: ['a.mp3'] });
    expect(await service.fetchFiles(['a.mp3'])).toEqual({ checked: false, missing: ['a.mp3'] });
    expect(fileRequests).not.toHaveBeenCalled();
  });

  it('fetches only the missing files of the list, not the dictionary, and leaves the full download alone', async () => {
    const stored = ['a.mp3'];
    vi.stubGlobal('caches', {
      keys: async () => ['v1'],
      open: async () => ({
        keys: async (url?: URL) =>
          url ? [{ url: url.href }] : wanted(stored).map((href) => ({ url: href })),
      }),
    });
    fileRequests.mockImplementation((file) => stored.push(file));
    const service = TestBed.inject(VoiceDownloadService);
    const result = await service.fetchFiles(['a.mp3', 'b.mp3', 'c.mp3']);
    expect(fileRequests.mock.calls.map(([file]) => file).sort()).toEqual(['b.mp3', 'c.mp3']);
    expect(result).toEqual({ checked: true, missing: [] });
    // The whole-dictionary download neither ran nor wrote its marker.
    expect(service.phase()).toBe('idle');
    expect(localStorage.getItem(VOICE_OFFLINE_STORAGE_KEY)).toBeNull();
  });

  it('reports a file the worker did not keep as still missing', async () => {
    cacheWith(['a.mp3']);
    const service = TestBed.inject(VoiceDownloadService);
    const result = await service.fetchFiles(['a.mp3', 'b.mp3']);
    expect(fileRequests.mock.calls.map(([file]) => file)).toEqual(['b.mp3']);
    expect(result).toEqual({ checked: true, missing: ['b.mp3'] });
  });

  it('does not count a file as stored when only an older version cache has it', async () => {
    // Cache 0 is an older app version that has both files; cache 1 (the one in use) lacks b.mp3.
    stubCaches(['a.mp3', 'b.mp3'], ['a.mp3']);
    const service = TestBed.inject(VoiceDownloadService);
    expect(await service.missingOf(['a.mp3', 'b.mp3'])).toEqual({
      checked: true,
      missing: ['b.mp3'],
    });
  });

  it('fetches a file the version in use lacks, even when an older version has it', async () => {
    const older = ['a.mp3', 'b.mp3'];
    const current = ['a.mp3'];
    stubCaches(older, current);
    // The worker serving this page stores the file in its own version's cache.
    fileRequests.mockImplementation((file) => current.push(file));
    const service = TestBed.inject(VoiceDownloadService);
    const result = await service.fetchFiles(['a.mp3', 'b.mp3']);
    expect(fileRequests.mock.calls.map(([file]) => file)).toEqual(['b.mp3']);
    expect(result).toEqual({ checked: true, missing: [] });
  });

  it('still reports the file missing when the version in use did not keep the download', async () => {
    stubCaches(['a.mp3', 'b.mp3'], ['a.mp3']);
    const service = TestBed.inject(VoiceDownloadService);
    const result = await service.fetchFiles(['a.mp3', 'b.mp3']);
    expect(fileRequests.mock.calls.map(([file]) => file)).toEqual(['b.mp3']);
    expect(result).toEqual({ checked: true, missing: ['b.mp3'] });
  });

  it('stops when told to', async () => {
    cacheWith([]);
    const controller = new AbortController();
    controller.abort();
    const service = TestBed.inject(VoiceDownloadService);
    await service.fetchFiles(['a.mp3', 'b.mp3'], controller.signal);
    expect(fileRequests).not.toHaveBeenCalled();
  });
});
