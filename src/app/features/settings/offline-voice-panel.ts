import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  DOCUMENT,
  ElementRef,
  inject,
  viewChild,
} from '@angular/core';
import {
  approximateVoiceMegabytes,
  VoiceDownloadService,
} from '../../core/services/voice-download.service';

const number = new Intl.NumberFormat('uk-UA');

@Component({
  selector: 'app-offline-voice-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './offline-voice-panel.html',
  styleUrls: ['../library/controls.scss', './panel.scss', './offline-voice-panel.scss'],
})
export class OfflineVoicePanel {
  private readonly doc = inject(DOCUMENT);
  private readonly download = inject(VoiceDownloadService);
  private readonly action = viewChild<ElementRef<HTMLButtonElement>>('action');
  private readonly status = viewChild<ElementRef<HTMLElement>>('status');
  private lastPhase = this.download.phase();

  protected readonly phase = this.download.phase;
  protected readonly total = this.download.total;
  protected readonly saved = this.download.saved;
  protected readonly failed = this.download.failed;
  protected readonly complete = this.download.complete;
  protected readonly outdated = this.download.outdated;
  protected readonly controlled = this.download.controlled;
  protected readonly saveData = this.download.saveData;
  protected readonly manifestFailed = this.download.manifestFailed;
  protected readonly megabytes = computed(() =>
    this.total() ? approximateVoiceMegabytes(this.total()) : 0,
  );
  protected readonly canStart = computed(() => this.controlled() && this.total() > 0);
  /** The bar and the count are shown while a run is going or has left something undone. */
  protected readonly showProgress = computed(
    () => this.phase() === 'running' || this.phase() === 'stopped' || this.failed() > 0,
  );
  protected readonly count = computed(
    () => `${number.format(this.saved())} з ${number.format(this.total())}`,
  );
  /** What the live region says. It changes only when something happens, never per file. */
  protected readonly statusText = computed(() => {
    const total = number.format(this.total());
    const saved = number.format(this.saved());
    switch (this.phase()) {
      case 'running':
        return 'Завантажуємо голосові файли. Не закривайте цю сторінку.';
      case 'stopped':
        return `Завантаження зупинено. Збережено ${saved} з ${total}.`;
      case 'finished':
        return this.failed() > 0
          ? `Збережено ${saved} з ${total}. Не вдалося завантажити: ${number.format(this.failed())}.`
          : 'Усі голосові файли збережено. Тепер словник звучить і без інтернету.';
      default:
        if (this.complete()) return 'Усі голосові файли збережено.';
        if (this.outdated()) {
          return 'У словнику з’явилися нові голоси. Завантажте їх, щоб усе звучало без інтернету.';
        }
        return '';
    }
  });

  constructor() {
    void this.download.prepare();

    // The button that was clicked is replaced by another one (or by none). Keep focus in the section.
    afterRenderEffect(() => {
      const phase = this.phase();
      if (phase === this.lastPhase) return;
      this.lastPhase = phase;
      const active = this.doc.activeElement;
      if (active && active !== this.doc.body) return;
      const action = this.action()?.nativeElement;
      (action && !action.disabled ? action : this.status()?.nativeElement)?.focus();
    });
  }

  protected start() {
    void this.download.start();
  }

  protected retry() {
    void this.download.retryFailed();
  }

  protected stop() {
    this.download.stop();
  }
}
