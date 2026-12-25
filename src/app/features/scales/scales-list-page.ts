import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { liveQuerySignal } from '../../core/live-query-signal';
import { rememberRemovalFocus, swallowClicksBriefly } from '../../core/removal-focus';
import { swallowTapBurst } from '../../core/repeated-tap';
import type { Scale } from '../../core/scale';
import { RemovalStatus } from '../../core/services/removal-status';
import { ScaleRepository } from '../../core/services/scale-repository';
import { VocabularyService } from '../../core/services/vocabulary.service';
import { createScaleTile } from '../kid-home/kid-home-config';
import { KidHomeStore } from '../kid-home/kid-home-store';
import { ShareDialog } from '../share/share-dialog';
import { SymbolImage } from '../symbols/symbol-image';
import { buildScaleFromTemplate, SCALE_TEMPLATES, type ScaleTemplate } from './scale-templates';
import { RevealAlert } from '../../core/reveal-alert';
import { savedFirst } from '../../core/saved-first';
import { saveErrorMessage } from '../../core/storage-errors';
import { UndoOffer } from '../../core/undo-offer';

@Component({
  selector: 'app-scales-list-page',
  imports: [NgTemplateOutlet, RevealAlert, RouterLink, ShareDialog, SymbolImage, UndoOffer],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './scales-list-page.html',
  styleUrl: './scales-list-page.scss',
})
export class ScalesListPage {
  private readonly repo = inject(ScaleRepository);
  private readonly kidHome = inject(KidHomeStore);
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
  private readonly status = inject(RemovalStatus);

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

  protected async duplicate(scale: Scale, tap: Event): Promise<void> {
    if (this.busy()) return;
    // The second tap of a double tap must not make another copy.
    swallowTapBurst(document, tap);
    this.busy.set(true);
    this.error.set('');
    // The page that is showing the status line now; a late message must not reach another page.
    const statusOwner = this.status.owner();
    try {
      await this.repo.duplicate(scale.id);
      this.status.note(`Копію шкали «${scale.title}» створено.`, statusOwner);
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
    const restoreFocus = rememberRemovalFocus(event.target, '.saved-card', '#saved-heading');
    const statusOwner = this.status.owner();
    let deleted = false;
    try {
      const keepTile = this.kidHome.keepTile(createScaleTile(scale.id).id);
      const undo = keepTile(await this.repo.delete(scale.id));
      deleted = true;
      this.status.announce(`Шкалу «${scale.title}» видалено.`, statusOwner, undo);
    } catch (error) {
      this.error.set(saveErrorMessage(error, 'Не вдалося видалити шкалу.'));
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
