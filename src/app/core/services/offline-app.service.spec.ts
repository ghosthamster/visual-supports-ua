import { DOCUMENT } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { SwUpdate } from '@angular/service-worker';
import { OFFLINE_APP_TIMES, OfflineAppService } from './offline-app.service';

const HASH = 'abc';
const FILES = ['/index.html', '/main.js', '/chunk.js'];

describe('OfflineAppService', () => {
  /** Cache Storage as the worker fills it: cache name → path → body. */
  let stored: Map<string, Map<string, unknown>>;
  let registration: { active: object | null; scope: string } | undefined;
  let controller: object | null;
  let online: boolean;
  const app = `ngsw:/:${HASH}:assets:app:cache`;
  const fetchFile = vi.fn();
  const checkForUpdate = vi.fn(async () => false);

  const caches = {
    has: async (name: string) => stored.has(name),
    open: async (name: string) => ({
      match: async (path: string) => {
        const body = stored.get(name)?.get(path);
        return body && { json: async () => body };
      },
      keys: async () =>
        [...(stored.get(name)?.keys() ?? [])].map((path) => ({ url: 'https://app.test' + path })),
    }),
  };

  function service(
    isEnabled = true,
    win: object = {},
    workerMs = 30,
    times: object = {},
  ): OfflineAppService {
    TestBed.configureTestingModule({
      providers: [
        { provide: SwUpdate, useValue: { isEnabled, checkForUpdate } },
        {
          provide: OFFLINE_APP_TIMES,
          useValue: { pollMs: 1, workerMs, stalledMs: 30, fileMs: 30, ...times },
        },
        {
          provide: DOCUMENT,
          useValue: {
            querySelectorAll: () => [],
            defaultView: {
              caches,
              navigator: {
                get onLine() {
                  return online;
                },
                serviceWorker: {
                  getRegistration: async () => registration,
                  get controller() {
                    return controller;
                  },
                },
              },
              ...win,
            },
          },
        },
      ],
    });
    return TestBed.inject(OfflineAppService);
  }

  beforeEach(() => {
    registration = { active: {}, scope: 'https://app.test/' };
    controller = {};
    online = true;
    stored = new Map([
      [
        'ngsw:/:db:control',
        new Map<string, unknown>([
          ['/latest', { latest: HASH }],
          [
            '/manifests',
            {
              [HASH]: {
                assetGroups: [
                  { name: 'app', installMode: 'prefetch', urls: FILES },
                  { name: 'audio', installMode: 'lazy', urls: ['/audio/a.mp3'] },
                ],
              },
            },
          ],
        ]),
      ],
      [app, new Map(FILES.map((file) => [file, {}]))],
    ]);
    // The worker stores what the page asks for.
    checkForUpdate.mockClear();
    fetchFile.mockReset().mockImplementation(async (url: string) => {
      stored.get(app)!.set(url, {});
      return new Response('');
    });
    vi.stubGlobal('fetch', fetchFile);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('is stored when every file of the app is; voice files do not count', async () => {
    const offline = service();
    expect(offline.state()).toBeUndefined();
    await offline.prepare();
    expect(offline.state()).toBe('stored');
    expect(fetchFile).not.toHaveBeenCalled();
  });

  it('asks for the missing files and waits for them', async () => {
    stored.get(app)!.delete('/chunk.js');
    let release!: () => void;
    fetchFile.mockImplementation(async (url: string) => {
      await new Promise<void>((resolve) => (release = resolve));
      stored.get(app)!.set(url, {});
      return new Response('');
    });
    const offline = service();
    const done = offline.prepare();
    await vi.waitFor(() => expect(fetchFile).toHaveBeenCalledWith('/chunk.js', expect.anything()));
    expect(offline.state()).toBe('saving');
    release();
    await done;
    expect(offline.state()).toBe('stored');
  });

  it('waits for a worker that is not there yet', async () => {
    const ready = registration;
    registration = undefined;
    const offline = service(true, {}, 5000);
    const done = offline.prepare();
    await vi.waitFor(() => expect(offline.state()).toBe('saving'));
    registration = ready;
    await done;
    expect(offline.state()).toBe('stored');
  });

  it('gives up when no worker ever comes', async () => {
    registration = undefined;
    const offline = service();
    await offline.prepare();
    expect(offline.state()).toBe('unsupported');
  });

  it('says it failed when a file never arrives, and succeeds on a later try', async () => {
    stored.get(app)!.delete('/chunk.js');
    fetchFile.mockRejectedValue(new TypeError('offline'));
    const offline = service();
    await offline.prepare();
    expect(offline.state()).toBe('failed');
    expect(checkForUpdate).not.toHaveBeenCalled();
    stored.get(app)!.set('/chunk.js', {});
    await offline.prepare();
    // A new version may have replaced the one that could not be stored.
    expect(checkForUpdate).toHaveBeenCalledOnce();
    expect(offline.state()).toBe('stored');
  });

  it('offline it only looks', async () => {
    online = false;
    stored.get(app)!.delete('/chunk.js');
    const offline = service();
    await offline.prepare();
    expect(offline.state()).toBe('failed');
    expect(fetchFile).not.toHaveBeenCalled();
  });

  it('does not count the time a phone kept the page asleep', async () => {
    stored.get(app)!.delete('/chunk.js');
    const now = vi.spyOn(Date, 'now');
    const start = performance.now();
    let slept = 0;
    now.mockImplementation(() => start + slept + performance.now());
    fetchFile.mockImplementationOnce(async () => {
      slept = 3_600_000;
      throw new TypeError('the network was suspended');
    });
    const offline = service(true, {}, 30, { stalledMs: 1000 });
    await offline.prepare();
    expect(offline.state()).toBe('stored');
    now.mockRestore();
  });

  it('offline before the worker came, it does not blame the browser', async () => {
    online = false;
    registration = undefined;
    const offline = service();
    await offline.prepare();
    expect(offline.state()).toBe('failed');
  });

  it.each([
    ['a disabled worker', false, {}],
    ['a browser without workers', true, { navigator: { onLine: true } }],
    ['a window without Cache Storage', true, { caches: undefined }],
    [
      'a window that refuses Cache Storage',
      true,
      { caches: { has: () => Promise.reject(new DOMException('no', 'SecurityError')) } },
    ],
  ])('is unsupported in %s', async (_, enabled, win) => {
    const offline = service(enabled, win);
    await offline.prepare();
    expect(offline.state()).toBe('unsupported');
  });
});
