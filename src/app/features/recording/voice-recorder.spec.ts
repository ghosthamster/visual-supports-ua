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

  it('does not call a clip ready any more after the owner dropped it', async () => {
    button('Записати голос')!.click();
    await tick();
    button('Зупинити запис')!.click();
    await tick();
    fixture.componentRef.setInput('recordingId', 'clip-1');
    await tick();
    expect(announced()).toBe('Запис збережено');
    fixture.componentRef.setInput('recordingId', undefined);
    await tick();
    expect(announced()).toBe('');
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

  describe('an interrupted recording', () => {
    const removed = vi.fn();
    beforeEach(() => {
      removed.mockClear();
      fixture.componentInstance.removed.subscribe(removed);
      fixture.componentRef.setInput('recordingId', 'old');
      fixture.detectChanges();
    });

    /** The recorder stops by itself, as when a call takes the microphone. */
    async function interrupt(start = 'Перезаписати') {
      const recorders: FakeRecorder[] = [];
      vi.stubGlobal(
        'MediaRecorder',
        class extends FakeRecorder {
          constructor() {
            super();
            recorders.push(this);
          }
        },
      );
      button(start)!.click();
      await tick(1200);
      recorders.at(-1)!.stop();
      await tick();
    }

    it('keeps the old clip and stores nothing until the teacher chooses', async () => {
      await interrupt();
      expect(add).not.toHaveBeenCalled();
      expect(recorded).toEqual([]);
      expect(root.querySelector('[role=alert]')?.textContent).toContain('Запис перервався');
      expect(root.querySelector('[role=alert]')?.textContent).toContain('Попередній запис');
      expect(fixture.componentInstance.busy()).toBe(true);
      expect(fixture.componentInstance.pendingStore()).toBeUndefined();
      expect(document.activeElement).toBe(button('Прослухати уривок'));

      button('Залишити попередній запис')!.click();
      await tick();
      expect(add).not.toHaveBeenCalled();
      expect(removed).not.toHaveBeenCalled();
      expect(fixture.componentInstance.busy()).toBe(false);
      expect(button('Прослухати')).toBeDefined();
      expect(root.querySelector('[role=alert]')).toBeNull();
    });

    it('hands the fragment over when the teacher takes it', async () => {
      await interrupt();
      button('Використати уривок')!.click();
      await tick();
      expect(add).toHaveBeenCalledOnce();
      expect(recorded).toEqual(['clip-1']);
      expect(fixture.componentInstance.busy()).toBe(false);
      expect(button('Використати уривок')).toBeUndefined();
    });

    it('keeps the fragment when storing it fails or a new attempt is cancelled', async () => {
      await interrupt();
      add.mockRejectedValueOnce(new Error('Запис закороткий. Запишіть довше.'));
      button('Використати уривок')!.click();
      await tick();
      expect(root.textContent).toContain('Запис закороткий');
      button('Записати ще раз')!.click();
      await tick();
      button('Скасувати')!.click();
      await tick();
      expect(button('Використати уривок')).toBeDefined();
      expect(recorded).toEqual([]);
    });

    it('keeps the fragment when a complete new recording cannot be stored', async () => {
      await interrupt();
      add.mockRejectedValueOnce(new Error('Запис закороткий. Запишіть довше.'));
      button('Записати ще раз')!.click();
      await tick();
      button('Зупинити запис')!.click();
      await tick();
      expect(root.textContent).toContain('Запис закороткий');
      expect(button('Використати уривок')).toBeDefined();
      expect(recorded).toEqual([]);
    });

    it('replaces the fragment by a complete new recording', async () => {
      await interrupt();
      button('Записати ще раз')!.click();
      await tick();
      button('Зупинити запис')!.click();
      await tick();
      expect(add).toHaveBeenCalledOnce();
      expect(recorded).toEqual(['clip-1']);
      expect(button('Використати уривок')).toBeUndefined();
    });

    it('asks about a first recording too, and drops the fragment for another page', async () => {
      fixture.componentRef.setInput('recordingId', undefined);
      fixture.componentRef.setInput('drafts', new Map());
      fixture.detectChanges();
      await interrupt('Записати голос');
      expect(root.querySelector('[role=alert]')?.textContent).not.toContain('Попередній запис');
      expect(button('Відкинути уривок')).toBeDefined();
      fixture.componentRef.setInput('drafts', new Map());
      await tick();
      expect(button('Використати уривок')).toBeUndefined();
      expect(fixture.componentInstance.busy()).toBe(false);
      expect(add).not.toHaveBeenCalled();
    });
  });
});
