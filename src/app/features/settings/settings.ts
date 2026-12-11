import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { type AppSettings, HAIR_OPTIONS, SKIN_OPTIONS } from '../../core/models';
import { SettingsService } from '../../core/services/settings.service';
import { BackupPanel } from './backup-panel';
import { ProfilePanel } from './profile-panel';

@Component({
  selector: 'app-settings',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, BackupPanel, ProfilePanel],
  templateUrl: './settings.html',
  styleUrls: ['../library/controls.scss', './panel.scss', './settings.scss'],
})
export class Settings {
  private readonly settings = inject(SettingsService);
  protected readonly draft = signal<AppSettings | undefined>(undefined);
  protected readonly error = signal('');
  protected readonly saved = signal(false);
  protected readonly busy = signal(false);
  protected readonly skins = SKIN_OPTIONS;
  protected readonly hair = HAIR_OPTIONS;
  protected readonly skinNames = {
    white: 'Світлий',
    black: 'Темний',
    assian: 'Світло-золотистий',
    mulatto: 'Світло-коричневий',
    aztec: 'Смаглявий',
  };
  protected readonly hairNames = {
    blonde: 'Біляве',
    brown: 'Каштанове',
    darkBrown: 'Темно-каштанове',
    gray: 'Сиве',
    darkGray: 'Темно-сіре',
    red: 'Руде',
    black: 'Чорне',
  };

  constructor() {
    void this.load();
  }

  protected async load() {
    this.error.set('');
    this.saved.set(false);
    this.draft.set(undefined);
    try {
      this.draft.set(await this.settings.load());
    } catch {
      this.error.set('Не вдалося завантажити налаштування.');
    }
  }

  protected async save(value: AppSettings) {
    if (this.busy()) return;
    this.busy.set(true);
    this.saved.set(false);
    this.error.set('');
    try {
      await this.settings.save({ ...value });
      this.saved.set(true);
    } catch {
      this.error.set('Не вдалося зберегти налаштування. Спробуйте ще раз.');
    } finally {
      this.busy.set(false);
    }
  }
}
