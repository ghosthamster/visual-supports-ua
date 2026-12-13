import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { MAX_RECORDING_MS } from '../../core/recording';
import { RecordingRepository } from '../../core/services/recording-repository';
import { VoiceRecorder } from './voice-recorder';

class FakeRecorder {
  state = 'inactive';
  mimeType = 'audio/webm';
  ondataavailable?: (event: { data: Blob }) => void;
  onstop?: (() => void) | null;
  onerror?: () => void;
  static isTypeSupported() {
    return false;
  }
  start() {
    this.state = 'recording';
  }
  stop() {
    this.state = 'inactive';
    this.ondataavailable?.({ data: new Blob(['voice'], { type: 'audio/webm' }) });
    this.onstop?.();
  }
}

describe('VoiceRecorder', () => {
  let tracksStopped = 0;
  let fixture: ComponentFixture<VoiceRecorder>;
  let root: HTMLElement;
  let add: ReturnType<typeof vi.fn>;
  let remove: ReturnType<typeof vi.fn>;
  const recorded: string[] = [];

  const button = (name: RegExp | string) =>
    [...root.querySelectorAll('button')].find((b) =>
      typeof name === 'string' ? b.textContent?.trim() === name : name.test(b.textContent ?? ''),
    );
  const announced = () => root.querySelector('[role=status]')?.textContent?.trim();
  const tick = async (ms = 0) => {
    await vi.advanceTimersByTimeAsync(ms);
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
  };

  beforeEach(() => {
    tracksStopped = 0;
    recorded.length = 0;
    vi.useFakeTimers();
    vi.stubGlobal('MediaRecorder', FakeRecorder);
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: () => Promise.resolve({ getTracks: () => [{ stop: () => tracksStopped++ }] }),
      },
    });
    add = vi.fn().mockResolvedValue('clip-1');
    remove = vi.fn().mockResolvedValue(undefined);
    TestBed.configureTestingModule({
      providers: [
        { provide: RecordingRepository, useValue: { add, delete: remove, blobs: vi.fn() } },
      ],
    });
    fixture = TestBed.createComponent(VoiceRecorder);
    fixture.componentRef.setInput('label', 'я');
    fixture.componentInstance.recorded.subscribe((id) => recorded.push(id));
    root = fixture.nativeElement;
    document.body.appendChild(root);
    fixture.detectChanges();
  });

  afterEach(() => {
    root.remove();
    vi.useRealTimers();
    Reflect.deleteProperty(navigator, 'mediaDevices');
    vi.unstubAllGlobals();
  });

  it('destroying it during a recording stops the capture, releases the microphone and saves nothing', async () => {
    button('Записати голос')!.click();
    await tick();
    expect(root.querySelector('[role=timer]')).not.toBeNull();
    fixture.destroy();
    await tick(MAX_RECORDING_MS);
    expect(tracksStopped).toBe(1);
    expect(add).not.toHaveBeenCalled();
    expect(recorded).toEqual([]);
  });

  it('destroying it while the permission prompt is open still releases the stream', async () => {
    let grant!: (stream: unknown) => void;
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: () => new Promise((resolve) => (grant = resolve)) },
    });
    button('Записати голос')!.click();
    await tick();
    fixture.destroy();
    grant({ getTracks: () => [{ stop: () => tracksStopped++ }] });
    await tick();
    expect(tracksStopped).toBe(1);
    expect(add).not.toHaveBeenCalled();
  });

  it('a clip that is still being stored when it is destroyed is deleted, not handed over', async () => {
    let finishAdd!: (id: string) => void;
    add.mockReturnValue(new Promise<string>((resolve) => (finishAdd = resolve)));
    button('Записати голос')!.click();
    await tick();
    button('Зупинити запис')!.click();
    await tick();
    expect(add).toHaveBeenCalledTimes(1);
    fixture.destroy();
    finishAdd('late');
    await tick();
    expect(remove).toHaveBeenCalledWith('late');
    expect(recorded).toEqual([]);
  });

  it('hands over the stored clip and announces the steps politely', async () => {
    button('Записати голос')!.click();
    await tick();
    expect(announced()).toBe('Запис почався');
    await tick(MAX_RECORDING_MS - 3000 + 200);
    expect(announced()).toBe('Залишилося 3 секунди');
    button('Зупинити запис')!.click();
    await tick();
    expect(recorded).toEqual(['clip-1']);
    expect(announced()).toBe('Запис збережено');
    expect(root.querySelector('[role=status]')?.getAttribute('aria-live')).toBe('polite');
  });

  it('stops an old preview when the controls are reused for another page', async () => {
    const pause = vi.fn();
    vi.stubGlobal(
      'Audio',
      class {
        play = () => Promise.resolve();
        pause = pause;
        removeAttribute = vi.fn();
        load = vi.fn();
      },
    );
    vi.stubGlobal('URL', { createObjectURL: () => 'blob:one', revokeObjectURL: vi.fn() });
    fixture.componentRef.setInput('recordingId', 'one');
    fixture.componentRef.setInput('drafts', new Map([['one', { blob: new Blob(['voice']) }]]));
    await tick();
    button('Прослухати')!.click();
    await tick();
    expect(button('Зупинити')).toBeDefined();
    fixture.componentRef.setInput('recordingId', 'two');
    await tick();
    expect(pause).toHaveBeenCalledOnce();
    expect(button('Прослухати')).toBeDefined();
  });

  it('announces a cancelled recording', async () => {
    button('Записати голос')!.click();
    await tick();
    button('Скасувати')!.click();
    await tick();
    expect(announced()).toBe('Запис скасовано');
    expect(recorded).toEqual([]);
  });

  it('waits for persistence before focusing playback and returns focus to Record after removal', async () => {
    let finish!: (id: string) => void;
    add.mockReturnValue(new Promise<string>((resolve) => (finish = resolve)));
    fixture.componentInstance.recorded.subscribe((id) =>
      fixture.componentRef.setInput('recordingId', id),
    );
    fixture.componentInstance.removed.subscribe(() =>
      fixture.componentRef.setInput('recordingId', undefined),
    );
    button('Записати голос')!.click();
    await tick();
    button('Зупинити запис')!.click();
    await tick();
    expect(button('Записати голос')!.disabled).toBe(true);
    expect(document.activeElement).not.toBe(button('Записати голос'));
    expect(fixture.componentInstance.pendingStore()).toBeDefined();
    finish('stored');
    await tick();
    expect(fixture.componentInstance.pendingStore()).toBeUndefined();
    expect(document.activeElement).toBe(button('Прослухати'));
    button('Видалити запис')!.focus();
    button('Видалити запис')!.click();
    await tick();
    expect(document.activeElement).toBe(button('Записати голос'));
  });

  it('keeps focus on the main control when the buttons are swapped', async () => {
    const start = button('Записати голос')!;
    start.focus();
    start.click();
    await tick();
    expect(document.activeElement).toBe(button('Зупинити запис'));
    button('Зупинити запис')!.click();
    await tick();
    expect(document.activeElement?.tagName).toBe('BUTTON');
    expect(root.contains(document.activeElement)).toBe(true);
    // The timer ends the recording by itself: focus stays in the recorder, not on the page.
    fixture.componentRef.setInput('recordingId', undefined);
    fixture.detectChanges();
    const again = button('Записати голос')!;
    again.focus();
    again.click();
    await tick();
    await tick(MAX_RECORDING_MS + 300);
    expect(root.contains(document.activeElement)).toBe(true);
  });
});
