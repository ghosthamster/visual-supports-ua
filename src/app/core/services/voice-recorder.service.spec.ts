import { TestBed } from '@angular/core/testing';
import { MAX_RECORDING_MS } from '../recording';
import { recorderErrorMessage, VoiceRecorderService } from './voice-recorder.service';

class FakeRecorder {
  static instances: FakeRecorder[] = [];
  static produce = () => new Blob(['voice'], { type: 'audio/webm;codecs=opus' });
  state = 'inactive';
  mimeType = 'audio/webm;codecs=opus';
  ondataavailable?: (event: { data: Blob }) => void;
  onstop?: (() => void) | null;
  onerror?: () => void;
  constructor(
    public stream: unknown,
    public options?: { mimeType?: string },
  ) {
    FakeRecorder.instances.push(this);
  }
  static isTypeSupported(type: string) {
    return type === 'audio/webm;codecs=opus';
  }
  start() {
    this.state = 'recording';
  }
  stop() {
    this.state = 'inactive';
    this.ondataavailable?.({ data: FakeRecorder.produce() });
    this.onstop?.();
  }
}

describe('VoiceRecorderService', () => {
  let tracksStopped: number;
  let getUserMedia: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    FakeRecorder.instances = [];
    FakeRecorder.produce = () => new Blob(['voice'], { type: 'audio/webm;codecs=opus' });
    tracksStopped = 0;
    getUserMedia = vi.fn().mockResolvedValue({
      getTracks: () => [{ stop: () => tracksStopped++ }],
    });
    vi.stubGlobal('MediaRecorder', FakeRecorder);
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia },
      configurable: true,
    });
    vi.useFakeTimers();
    TestBed.configureTestingModule({ providers: [VoiceRecorderService] });
  });
  afterEach(() => {
    vi.useRealTimers();
    Reflect.deleteProperty(navigator, 'mediaDevices');
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('records until stopped, shows the time and releases the microphone', async () => {
    const service = TestBed.inject(VoiceRecorderService);
    const result = service.record();
    await vi.advanceTimersByTimeAsync(0);
    expect(service.state()).toBe('recording');
    expect(FakeRecorder.instances[0].options?.mimeType).toBe('audio/webm;codecs=opus');
    await vi.advanceTimersByTimeAsync(3100);
    expect(service.elapsedMs()).toBeGreaterThanOrEqual(3000);
    service.stop();
    const clip = await result;
    expect(clip?.blob.type).toBe('audio/webm');
    expect(clip?.durationMs).toBeGreaterThanOrEqual(3000);
    expect(service.state()).toBe('idle');
    expect(tracksStopped).toBe(1);
    expect(service.error()).toBe('');
  });

  it('stops by itself after the time limit', async () => {
    const service = TestBed.inject(VoiceRecorderService);
    const result = service.record();
    await vi.advanceTimersByTimeAsync(MAX_RECORDING_MS + 200);
    const clip = await result;
    expect(clip?.durationMs).toBe(MAX_RECORDING_MS);
    expect(service.elapsedMs()).toBe(MAX_RECORDING_MS);
    expect(service.state()).toBe('idle');
  });

  it('explains a refused microphone in Ukrainian', async () => {
    getUserMedia.mockRejectedValue(new DOMException('no', 'NotAllowedError'));
    const service = TestBed.inject(VoiceRecorderService);
    expect(await service.record()).toBeUndefined();
    expect(service.error()).toContain('дозволу на мікрофон');
    expect(service.state()).toBe('idle');
  });

  it('explains a missing microphone, a busy one and other failures', () => {
    expect(recorderErrorMessage(new DOMException('', 'NotFoundError'))).toContain('не знайдено');
    expect(recorderErrorMessage(new DOMException('', 'NotReadableError'))).toContain('зайнятий');
    expect(recorderErrorMessage(new Error('x'))).toContain('Не вдалося записати');
  });

  it('says so when the browser cannot record', async () => {
    vi.stubGlobal('MediaRecorder', undefined);
    const service = TestBed.inject(VoiceRecorderService);
    expect(service.supported).toBe(false);
    expect(await service.record()).toBeUndefined();
    expect(service.error()).toContain('не вміє записувати');
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it('cancel gives no clip and releases the microphone', async () => {
    const service = TestBed.inject(VoiceRecorderService);
    const result = service.record();
    await vi.advanceTimersByTimeAsync(500);
    service.cancel();
    expect(await result).toBeUndefined();
    expect(tracksStopped).toBe(1);
    expect(service.state()).toBe('idle');
    expect(service.error()).toBe('');
  });

  it('ignores queued data, errors and stop from a cancelled recorder during the next take', async () => {
    const service = TestBed.inject(VoiceRecorderService);
    const first = service.record();
    await vi.advanceTimersByTimeAsync(0);
    const old = FakeRecorder.instances[0];
    const lateStop = old.onstop!;
    vi.spyOn(old, 'stop').mockImplementation(() => {
      old.state = 'inactive';
    });
    service.stop();
    service.cancel();
    expect(await first).toBeUndefined();
    const next = service.record();
    await vi.advanceTimersByTimeAsync(0);
    old.ondataavailable?.({ data: new Blob(['discarded']) });
    lateStop();
    old.onerror?.();
    expect(service.state()).toBe('recording');
    expect(service.error()).toBe('');
    expect(tracksStopped).toBe(1);
    service.stop();
    expect((await next)?.blob.size).toBe(FakeRecorder.produce().size);
    expect(tracksStopped).toBe(2);
  });

  it('reports an empty recording', async () => {
    FakeRecorder.produce = () => new Blob([], { type: 'audio/webm' });
    const service = TestBed.inject(VoiceRecorderService);
    const result = service.record();
    await vi.advanceTimersByTimeAsync(200);
    service.stop();
    expect(await result).toBeUndefined();
    expect(service.error()).toContain('порожній');
  });

  it('does not start twice and cleans up when destroyed', async () => {
    const service = TestBed.inject(VoiceRecorderService);
    void service.record();
    await vi.advanceTimersByTimeAsync(0);
    expect(await service.record()).toBeUndefined();
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    TestBed.resetTestingModule();
    expect(tracksStopped).toBe(1);
  });

  it('cancelling while the permission prompt is open releases the stream when it arrives', async () => {
    let grant!: (stream: unknown) => void;
    getUserMedia.mockReturnValue(new Promise((resolve) => (grant = resolve)));
    const service = TestBed.inject(VoiceRecorderService);
    const result = service.record();
    expect(service.state()).toBe('starting');
    service.cancel();
    expect(service.state()).toBe('idle');
    grant({ getTracks: () => [{ stop: () => tracksStopped++ }] });
    expect(await result).toBeUndefined();
    expect(tracksStopped).toBe(1);
    expect(FakeRecorder.instances).toHaveLength(0);
    expect(service.state()).toBe('idle');
    expect(service.error()).toBe('');
  });

  it('a late stream from a cancelled attempt does not disturb a newer recording', async () => {
    const grants: ((stream: unknown) => void)[] = [];
    getUserMedia.mockImplementation(() => new Promise((resolve) => grants.push(resolve)));
    const service = TestBed.inject(VoiceRecorderService);
    const first = service.record();
    service.cancel();
    const second = service.record();
    grants[1]({ getTracks: () => [{ stop: () => tracksStopped++ }] });
    await vi.advanceTimersByTimeAsync(0);
    expect(service.state()).toBe('recording');
    grants[0]({ getTracks: () => [{ stop: () => tracksStopped++ }] });
    await vi.advanceTimersByTimeAsync(0);
    expect(await first).toBeUndefined();
    expect(tracksStopped).toBe(1);
    expect(service.state()).toBe('recording');
    service.stop();
    expect(await second).toBeDefined();
    expect(tracksStopped).toBe(2);
  });

  it('a refused permission after a cancel shows no error', async () => {
    let refuse!: (error: unknown) => void;
    getUserMedia.mockReturnValue(new Promise((_, reject) => (refuse = reject)));
    const service = TestBed.inject(VoiceRecorderService);
    const result = service.record();
    service.cancel();
    refuse(new DOMException('no', 'NotAllowedError'));
    expect(await result).toBeUndefined();
    expect(service.error()).toBe('');
  });
});
