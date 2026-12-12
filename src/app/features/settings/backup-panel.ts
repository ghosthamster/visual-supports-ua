import { ChangeDetectionStrategy, Component, inject, output, signal } from '@angular/core';
import { BackupService } from '../../core/services/backup.service';
import { VoiceSettingsService } from '../../core/services/voice-settings.service';
import { THEME_STORAGE_KEY, ThemeService } from '../../core/theme.service';

interface PendingBackup {
  file: File;
  counts: Awaited<ReturnType<BackupService['inspectBackup']>>;
  local: Awaited<ReturnType<BackupService['localCounts']>>;
}

/** Typed confirmations ignore case and surrounding spaces. */
export function confirmed(typed: string, word: string): boolean {
  return typed.trim().toLocaleUpperCase('uk') === word;
}

function localDate() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

@Component({
  selector: 'app-backup-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './backup-panel.html',
  styleUrls: ['../library/controls.scss', './panel.scss'],
})
export class BackupPanel {
  private readonly service = inject(BackupService);
  private readonly theme = inject(ThemeService);
  private readonly voice = inject(VoiceSettingsService);
  protected readonly confirmed = confirmed;
  protected readonly typedReplace = signal('');
  readonly resetSettings = output<void>();
  protected readonly pending = signal<PendingBackup | undefined>(undefined);
  protected readonly replacing = signal(false);
  protected readonly typed = signal('');
  protected readonly busy = signal(false);
  protected readonly status = signal('');
  protected readonly error = signal('');

  private async run(action: () => Promise<void>) {
    if (this.busy()) return;
    this.busy.set(true);
    this.status.set('');
    this.error.set('');
    try {
      await action();
    } catch (error) {
      this.error.set(
        error instanceof Error && /[а-яіїє]/i.test(error.message)
          ? error.message
          : 'Не вдалося виконати дію. Перевірте файл і вільне місце на пристрої.',
      );
    } finally {
      this.busy.set(false);
    }
  }

  protected download() {
    return this.run(async () => {
      const url = URL.createObjectURL(await this.service.exportBackup());
      const link = document.createElement('a');
      link.href = url;
      link.download = 'vizualni-pidtrymky-' + localDate() + '.json';
      try {
        link.click();
      } finally {
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    });
  }

  protected inspect(input: HTMLInputElement, dialog: HTMLDialogElement) {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    return this.run(async () => {
      const counts = await this.service.inspectBackup(file);
      const local = await this.service.localCounts();
      this.pending.set({ file, counts, local });
      this.replacing.set(false);
      this.typedReplace.set('');
      dialog.showModal();
    });
  }

  protected restore(mode: 'merge' | 'replace', dialog: HTMLDialogElement) {
    const backup = this.pending();
    if (
      !backup ||
      (mode === 'replace' && (!this.replacing() || !confirmed(this.typedReplace(), 'ЗАМІНИТИ')))
    )
      return;
    dialog.close();
    return this.run(async () => {
      await this.service.importBackup(backup.file, mode);
      if (mode === 'replace') this.resetSettings.emit();
      this.status.set('Дані відновлено.');
    });
  }

  protected clear(dialog: HTMLDialogElement) {
    if (!confirmed(this.typed(), 'ВИДАЛИТИ')) return;
    dialog.close();
    return this.run(async () => {
      await this.service.clearAll();
      try {
        localStorage.removeItem(THEME_STORAGE_KEY);
      } catch {
        // Storage may be blocked; the theme is not personal data.
      }
      this.theme.setTheme('auto');
      this.voice.reset();
      this.resetSettings.emit();
      this.status.set('Усі локальні дані видалено.');
    });
  }
}
