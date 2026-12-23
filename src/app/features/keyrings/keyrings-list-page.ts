import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { liveQuerySignal } from '../../core/live-query-signal';
import type { KeyringSet } from '../../core/keyring';
import { announceText } from '../../core/announce';
import { rememberRemovalFocus, swallowClicksBriefly } from '../../core/removal-focus';
import { KeyringRepository } from '../../core/services/keyring-repository';
import { SettingsService } from '../../core/services/settings.service';
import { normalizeFontName } from '../boards/board-ui.types';
import { ShareDialog } from '../share/share-dialog';
import { SymbolImage } from '../symbols/symbol-image';
import { KEYRING_SIZE_LABEL } from './keyring-layout';
import {
  buildKeyringPreset,
  KEYRING_PRESETS,
  type KeyringPreset,
  keyringPresetPicture,
} from './keyring-presets';
import { savedFirst } from '../../core/saved-first';
import { saveErrorMessage } from '../../core/storage-errors';

/** «в 1 картці», «2 картки», «5 карток». */
export function cardsPhrase(count: number): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return `${count} картка`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${count} картки`;
  return `${count} карток`;
}

@Component({
  selector: 'app-keyrings-list-page',
  imports: [NgTemplateOutlet, RouterLink, ShareDialog, SymbolImage],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './keyrings-list-page.html',
  styleUrl: './keyrings-list-page.scss',
})
export class KeyringsListPage {
  private readonly repo = inject(KeyringRepository);
  private readonly settings = inject(SettingsService);
  private readonly router = inject(Router);

  protected readonly presets = KEYRING_PRESETS.map((preset) => ({
    preset,
    picture: keyringPresetPicture(preset.cards[preset.previewIndex].word),
  }));
  private readonly setsQuery = liveQuerySignal<KeyringSet[]>(this.repo.sets);
  protected readonly sets = this.setsQuery.value;
  protected readonly loadFailed = this.setsQuery.failed;
  /** Saved items come first once there are some; see savedFirst. */
  protected readonly savedFirst = savedFirst(this.sets);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly status = signal('');
  protected readonly sizeLabel = KEYRING_SIZE_LABEL;
  protected readonly cardsPhrase = cardsPhrase;

  protected createEmpty(): Promise<void> {
    return this.create({ title: 'Новий набір' });
  }

  protected createFromPreset(preset: KeyringPreset): Promise<void> {
    return this.create(buildKeyringPreset(preset));
  }

  protected async duplicate(set: KeyringSet): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.status.set('');
    try {
      await this.repo.duplicate(set.id);
      swallowClicksBriefly(); // The second click of a double click must not make another copy.
      announceText(this.status, `Копію набору «${set.title}» створено.`);
    } catch (error) {
      this.error.set(saveErrorMessage(error, 'Не вдалося створити копію набору.'));
    } finally {
      this.busy.set(false);
    }
  }

  /**
   * `dialog` is the confirm dialog: it stays open (its button disabled) until the delete is done,
   * so a double click on «Видалити» cannot reach the link lying under it.
   */
  protected async remove(set: KeyringSet, event: Event, dialog: HTMLDialogElement): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.status.set('');
    const restoreFocus = rememberRemovalFocus(event.target, '.saved-card', '#saved-heading');
    let deleted = false;
    try {
      await this.repo.delete(set.id);
      deleted = true;
      announceText(this.status, `Набір «${set.title}» видалено.`);
    } catch {
      this.error.set('Не вдалося видалити набір.');
    } finally {
      this.busy.set(false);
      dialog.close();
      if (deleted) {
        // A second click of a double click must not reach the page under the closing dialog.
        swallowClicksBriefly();
        restoreFocus();
      }
    }
  }

  private async create(options: Parameters<KeyringRepository['create']>[0]): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      // A new set starts with the teacher's own label, letter case and font choices.
      const { labelPosition, letterCase, fontFamily } = await this.settings.load();
      const set = await this.repo.create({
        ...options,
        defaults: {
          labelPosition,
          letterCase,
          fontFamily: normalizeFontName(fontFamily),
        },
      });
      await this.router.navigate(['/keyrings', set.id]);
    } catch (error) {
      this.error.set(
        saveErrorMessage(
          error,
          'Не вдалося створити набір. Перевірте, чи є вільне місце на пристрої.',
        ),
      );
    } finally {
      this.busy.set(false);
    }
  }
}
