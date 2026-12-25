import type { Page } from '@playwright/test';

/** A short silent mono 8-bit WAV that Chromium really decodes. */
const WAV_BASE64 = (() => {
  const samples = 1600;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + samples, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(8000, 24);
  header.writeUInt32LE(8000, 28);
  header.writeUInt16LE(1, 32);
  header.writeUInt16LE(8, 34);
  header.write('data', 36);
  header.writeUInt32LE(samples, 40);
  return Buffer.concat([header, Buffer.alloc(samples, 128)]).toString('base64');
})();

type Mic = 'ok' | 'denied' | 'none';

/**
 * Replaces the microphone and MediaRecorder with fakes, and records every Web Speech utterance
 * and every audio source the page starts playing.
 */
export async function mockMedia(page: Page, mic: Mic = 'ok') {
  const spoken: string[] = [];
  const played: string[] = [];
  await page.exposeFunction('recordSpoken', (text: string) => spoken.push(text));
  await page.exposeFunction('recordPlayed', (src: string) => played.push(src));
  await page.addInitScript(
    ({ wav, mode }) => {
      Object.defineProperty(window, 'speechSynthesis', {
        value: Object.assign(new EventTarget(), {
          getVoices: () => [{ lang: 'uk-UA' }],
          cancel: () => undefined,
          speak: (u: SpeechSynthesisUtterance) => Reflect.get(window, 'recordSpoken')(u.text),
        }),
      });
      Object.defineProperty(window, 'SpeechSynthesisUtterance', {
        value: class {
          constructor(public text: string) {}
        },
      });
      const play = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
        Reflect.get(window, 'recordPlayed')(this.src.slice(0, 5));
        // A test machine has no loudspeaker: Firefox then stops a clip with an error, unless it is silent.
        this.volume = 0;
        return play.call(this);
      };
      const micStops = (): number => Reflect.get(window, '__tracksStopped') ?? 0;
      if (mode === 'none') {
        Reflect.deleteProperty(window, 'MediaRecorder');
        return;
      }
      Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: {
          getUserMedia: () =>
            mode === 'denied'
              ? Promise.reject(new DOMException('denied', 'NotAllowedError'))
              : Promise.resolve({
                  getTracks: () => [
                    {
                      stop: () => {
                        Reflect.set(window, '__tracksStopped', micStops() + 1);
                      },
                    },
                  ],
                }),
        },
      });
      class FakeRecorder {
        state = 'inactive';
        mimeType = 'audio/wav';
        ondataavailable?: (event: { data: Blob }) => void;
        onstop?: () => void;
        static isTypeSupported() {
          return false;
        }
        start() {
          this.state = 'recording';
          Reflect.set(window, '__recorder', this);
        }
        stop() {
          this.state = 'inactive';
          const bytes = Uint8Array.from(atob(wav), (c) => c.charCodeAt(0));
          this.ondataavailable?.({ data: new Blob([bytes], { type: 'audio/wav' }) });
          this.onstop?.();
        }
      }
      Object.defineProperty(window, 'MediaRecorder', { value: FakeRecorder, configurable: true });
    },
    { wav: WAV_BASE64, mode: mic },
  );
  return { spoken, played };
}
