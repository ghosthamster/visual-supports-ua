import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { liveQuerySignal } from '../../core/live-query-signal';
import {
  passportLabel,
  passportSymbolIds,
  PASSPORT_SECTION_IDS,
  type Passport,
} from '../../core/passport';
import { rememberRemovalFocus, swallowClicksBriefly } from '../../core/removal-focus';
import { swallowTapBurst } from '../../core/repeated-tap';
import { RemovalStatus } from '../../core/services/removal-status';
import { PassportRepository } from '../../core/services/passport-repository';
import { VocabularyService } from '../../core/services/vocabulary.service';
import { PreviewSymbol } from '../library/preview-symbol';
import {
  buildPassportFromTemplate,
  PASSPORT_TEMPLATES,
  type PassportTemplate,
} from './passport-templates';
import { resolveScaleTemplateSymbol } from '../scales/scale-templates';
import { RevealAlert } from '../../core/reveal-alert';
import { savedFirst } from '../../core/saved-first';
import { saveErrorMessage } from '../../core/storage-errors';
import { UndoOffer } from '../../core/undo-offer';

const relative = new Intl.RelativeTimeFormat('uk', { numeric: 'auto' });

/** «щойно», «2 дні тому»: how long ago a passport was changed. */
export function changedAgo(updatedAt: number, now: number): string {
  const diff = updatedAt - now;
  for (const [unit, ms] of [
    ['year', 365 * 86_400_000],
    ['month', 30 * 86_400_000],
    ['day', 86_400_000],
    ['hour', 3_600_000],
    ['minute', 60_000],
  ] as const) {
    if (Math.abs(diff) >= ms) return relative.format(Math.trunc(diff / ms), unit);
  }
  return 'щойно';
}

/** «1 пункт», «2 пункти», «5 пунктів», «21 пункт». */
export function itemCountLabel(count: number): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  const word =
    mod10 === 1 && mod100 !== 11
      ? 'пункт'
      : mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)
        ? 'пункти'
        : 'пунктів';
  return `${count} ${word}`;
}

@Component({
  selector: 'app-passports-list-page',
  imports: [NgTemplateOutlet, RevealAlert, RouterLink, PreviewSymbol, UndoOffer],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './passports-list-page.html',
  styleUrl: './passports-list-page.scss',
})
export class PassportsListPage {
  private readonly repo = inject(PassportRepository);
  private readonly dictionary = inject(VocabularyService);
  private readonly router = inject(Router);

  protected readonly templates = PASSPORT_TEMPLATES.map((template) => ({
    template,
    pictures: template.preview.map((key) => resolveScaleTemplateSymbol(key).imageUrl ?? ''),
  }));

  private readonly passportsQuery = liveQuerySignal<Passport[]>(this.repo.passports);
  protected readonly passports = this.passportsQuery.value;
  protected readonly loadFailed = this.passportsQuery.failed;
  protected readonly cards = computed(() =>
    this.passports()?.map((passport) => ({
      passport,
      label: passportLabel(passport),
      count: PASSPORT_SECTION_IDS.reduce((sum, id) => sum + passport.sections[id].length, 0),
      pictures: passportSymbolIds(passport).slice(0, 3),
    })),
  );
  /** Saved items come first once there are some; see savedFirst. */
  protected readonly savedFirst = savedFirst(this.cards);
  /** «Щойно» and the like are counted from the moment the list last changed. */
  protected readonly now = computed(() => (this.passports(), Date.now()));
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  private readonly status = inject(RemovalStatus);
  protected readonly changedAgo = changedAgo;
  protected readonly itemCountLabel = itemCountLabel;

  protected createEmpty(): Promise<void> {
    return this.open(() => this.repo.create());
  }

  protected createFromTemplate(template: PassportTemplate): Promise<void> {
    return this.open(async () => {
      // Saved pictures also carry the dictionary's aliases as search keywords (a lazy chunk, cached
      // offline); without it the passport is still created, with the label as its only keyword.
      const dictionary = await this.dictionary.load().catch(() => undefined);
      return this.repo.create(buildPassportFromTemplate(template, dictionary));
    });
  }

  protected async duplicate(passport: Passport, tap: Event): Promise<void> {
    if (this.busy()) return;
    // The second tap of a double tap must not make another copy.
    swallowTapBurst(document, tap);
    this.busy.set(true);
    this.error.set('');
    // The page that is showing the status line now; a late message must not reach another page.
    const statusOwner = this.status.owner();
    try {
      await this.repo.duplicate(passport.id);
      this.status.note(`Копію паспорта «${passportLabel(passport)}» створено.`, statusOwner);
    } catch (error) {
      this.error.set(saveErrorMessage(error, 'Не вдалося створити копію паспорта.'));
    } finally {
      this.busy.set(false);
    }
  }

  /**
   * `dialog` is the confirm dialog: it stays open (its button disabled) until the delete is done,
   * so a double click on «Видалити» cannot reach the «Друк» link lying under it.
   */
  protected async remove(
    passport: Passport,
    event: Event,
    dialog: HTMLDialogElement,
  ): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    const restoreFocus = rememberRemovalFocus(event.target, 'article.saved-card', '#saved-heading');
    const statusOwner = this.status.owner();
    let deleted = false;
    try {
      const undo = await this.repo.delete(passport.id);
      deleted = true;
      this.status.announce(`Паспорт «${passportLabel(passport)}» видалено.`, statusOwner, undo);
    } catch (error) {
      this.error.set(saveErrorMessage(error, 'Не вдалося видалити паспорт.'));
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

  private async open(make: () => Promise<Passport>): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      const passport = await make();
      await this.router.navigate(['/passports', passport.id]);
    } catch (error) {
      this.error.set(
        saveErrorMessage(
          error,
          'Не вдалося створити паспорт. Перевірте, чи є вільне місце на пристрої.',
        ),
      );
    } finally {
      this.busy.set(false);
    }
  }
}
