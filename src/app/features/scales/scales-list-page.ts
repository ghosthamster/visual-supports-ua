import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { liveQuerySignal } from '../../core/live-query-signal';
import { announceText } from '../../core/announce';
import { rememberRemovalFocus, swallowClicksBriefly } from '../../core/removal-focus';
import type { Scale } from '../../core/scale';
import { ScaleRepository } from '../../core/services/scale-repository';
import { VocabularyService } from '../../core/services/vocabulary.service';
import { ShareDialog } from '../share/share-dialog';
import { SymbolImage } from '../symbols/symbol-image';
import { buildScaleFromTemplate, SCALE_TEMPLATES, type ScaleTemplate } from './scale-templates';
import { RevealAlert } from '../../core/reveal-alert';
import { savedFirst } from '../../core/saved-first';
import { saveErrorMessage } from '../../core/storage-errors';

@Component({
  selector: 'app-scales-list-page',
  imports: [NgTemplateOutlet, RevealAlert, RouterLink, ShareDialog, SymbolImage],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './scales-list-page.html',
  styleUrl: './scales-list-page.scss',
})
export class ScalesListPage {
  private readonly repo = inject(ScaleRepository);
  private readonly router = inject(Router);
  private readonly dictionary = inject(VocabularyService);

  protected readonly templates = SCALE_TEMPLATES.map((template) => {
    const built = buildScaleFromTemplate(template);
    return {
      template,
      picture: built.pictures[template.previewIndex],
      colors: template.levels.map((level) => level.color),
    };
  });

  private readonly scalesQuery = liveQuerySignal<Scale[]>(this.repo.scales);
  protected readonly scales = this.scalesQuery.value;
  protected readonly loadFailed = this.scalesQuery.failed;
  /** Saved items come first once there are some; see savedFirst. */
  protected readonly savedFirst = savedFirst(this.scales);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly status = signal('');

  protected levelCountLabel(count: number): string {
    return count === 3 ? '3 рівні' : '5 рівнів';
  }

  protected async createEmpty(): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      const scale = await this.repo.create({ title: 'Нова шкала', levelCount: 5 });
      await this.router.navigate(['/scales', scale.id]);
    } catch (error) {
      this.error.set(
        saveErrorMessage(
          error,
          'Не вдалося створити шкалу. Перевірте, чи є вільне місце на пристрої.',
        ),
      );
    } finally {
      this.busy.set(false);
    }
  }

  protected async createFromTemplate(template: ScaleTemplate): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      // Saved pictures also carry the dictionary's aliases as search keywords (a lazy chunk, cached
      // offline). Without it the scale is still created, with the label as its only keyword.
      const dictionary = await this.dictionary.load().catch(() => undefined);
      const preset = buildScaleFromTemplate(template, dictionary);
      const scale = await this.repo.create(preset);
      await this.router.navigate(['/scales', scale.id]);
    } catch (error) {
      this.error.set(
        saveErrorMessage(
          error,
          'Не вдалося створити шкалу. Перевірте, чи є вільне місце на пристрої.',
        ),
      );
    } finally {
      this.busy.set(false);
    }
  }

  protected async duplicate(scale: Scale): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.status.set('');
    try {
      await this.repo.duplicate(scale.id);
      swallowClicksBriefly(); // The second click of a double click must not make another copy.
      announceText(this.status, `Копію шкали «${scale.title}» створено.`);
    } catch (error) {
      this.error.set(saveErrorMessage(error, 'Не вдалося створити копію шкали.'));
    } finally {
      this.busy.set(false);
    }
  }

  /**
   * `dialog` is the confirm dialog: it stays open (its button disabled) until the delete is done,
   * so a double click on «Видалити» cannot reach the link lying under it.
   */
  protected async remove(scale: Scale, event: Event, dialog: HTMLDialogElement): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.status.set('');
    const restoreFocus = rememberRemovalFocus(event.target, '.saved-card', '#saved-heading');
    let deleted = false;
    try {
      await this.repo.delete(scale.id);
      deleted = true;
      announceText(this.status, `Шкалу «${scale.title}» видалено.`);
    } catch {
      this.error.set('Не вдалося видалити шкалу.');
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
}
