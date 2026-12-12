import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { UkSpeechService } from '../../core/services/uk-speech.service';
import { VoiceSettingsService } from '../../core/services/voice-settings.service';
import {
  formatVoiceRate,
  isRemoteVoice,
  MAX_VOICE_RATE,
  MIN_VOICE_RATE,
  onlyBasicVoices,
  voiceId,
} from '../../core/uk-voice';

export const VOICE_PREVIEW_TEXT = 'Привіт! Я читатиму картки вголос.';

@Component({
  selector: 'app-voice-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [UkSpeechService],
  templateUrl: './voice-panel.html',
  styleUrls: ['../library/controls.scss', './panel.scss'],
})
export class VoicePanel {
  private readonly speech = inject(UkSpeechService);
  private readonly settings = inject(VoiceSettingsService);
  /** Ukrainian voices; the service keeps polling for a few seconds if they load late. */
  protected readonly voices = this.speech.ukVoices;
  protected readonly rate = this.settings.rate;
  protected readonly rateText = computed(() => formatVoiceRate(this.rate()));
  protected readonly minRate = MIN_VOICE_RATE;
  protected readonly maxRate = MAX_VOICE_RATE;
  protected readonly voiceId = voiceId;
  protected readonly isRemote = isRemoteVoice;
  /** The chosen voice, or '' for automatic; a voice that is gone counts as automatic. */
  protected readonly selected = computed(() => {
    const chosen = this.settings.voiceId();
    return chosen && this.hasVoice(chosen) ? chosen : '';
  });
  protected readonly needsBetter = computed(() => onlyBasicVoices(this.voices()));
  protected readonly none = computed(() => this.voices().length === 0);
  /** Still looking: the first voice may arrive a moment after the page opens. */
  protected readonly searching = computed(() => this.none() && this.speech.searching());
  private readonly previewed = signal(false);
  protected readonly previewFailed = computed(
    () => this.previewed() && this.speech.unavailable() && !this.none(),
  );

  private hasVoice(id: string): boolean {
    return this.voices().some((v) => voiceId(v) === id);
  }

  protected chooseVoice(id: string) {
    this.settings.setVoice(id || null);
  }

  protected chooseRate(value: string) {
    this.settings.setRate(Number(value));
  }

  protected preview() {
    this.previewed.set(true);
    this.speech.speak(VOICE_PREVIEW_TEXT);
  }
}
