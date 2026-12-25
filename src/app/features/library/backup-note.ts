import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { type BackupReason, copyDate } from '../../core/services/backup-reminder';

/** A calm reminder on the home page that the teacher's work is only in this browser. */
@Component({
  selector: 'app-backup-note',
  imports: [RouterLink],
  template: `
    <div class="note" role="note" aria-label="Нагадування про резервну копію">
      <div class="text">
        <p class="title">{{ title() }}</p>
        <p>
          Вони є лише в цьому браузері й зникнуть, якщо очистити його дані або втратити пристрій.
        </p>
      </div>
      <div class="row">
        <a class="secondary" routerLink="/settings" fragment="backup">Зберегти копію</a>
        <button type="button" class="quiet" (click)="later.emit()">Нагадати пізніше</button>
      </div>
    </div>
  `,
  styleUrls: ['./controls.scss', './backup-note.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BackupNote {
  readonly reason = input.required<BackupReason>();
  readonly later = output<void>();
  protected readonly title = computed(() => {
    const { copy } = this.reason();
    if (!copy) return 'Збережіть копію своїх матеріалів';
    return copy.restored
      ? `${copyDate(copy)} дані відновлено з копії. Відтоді з’явилися зміни.`
      : `Остання копія: ${copyDate(copy)} Відтоді з’явилися зміни.`;
  });
}
