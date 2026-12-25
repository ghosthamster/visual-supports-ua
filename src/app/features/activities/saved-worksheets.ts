import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DOCUMENT,
  inject,
  input,
  linkedSignal,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { rememberRemovalFocus, swallowClicksBriefly } from '../../core/removal-focus';
import { swallowTapBurst } from '../../core/repeated-tap';
import { RevealAlert } from '../../core/reveal-alert';
import { RemovalStatus } from '../../core/services/removal-status';
import { WorksheetRepository } from '../../core/services/worksheet-repository';
import { saveErrorMessage } from '../../core/storage-errors';
import { UndoOffer } from '../../core/undo-offer';
import { ShareDialog } from '../share/share-dialog';
import { kindTitle, type Worksheet } from '../../core/worksheet';

/** The list stands above the page's settings, so it starts short. */
const SHOWN_AT_FIRST = 4;

/** «Мої завдання»: the worksheets saved under a name. */
@Component({
  selector: 'app-saved-worksheets',
  imports: [RevealAlert, RouterLink, ShareDialog, UndoOffer],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './saved-worksheets.html',
  styleUrl: './saved-worksheets.scss',
})
export class SavedWorksheets {
  private readonly repo = inject(WorksheetRepository);
  private readonly status = inject(RemovalStatus);
  private readonly document = inject(DOCUMENT);

  /** Undefined when they could not be read. */
  readonly sheets = input.required<readonly Worksheet[] | undefined>();
  readonly failed = input(false);

  protected readonly kindTitle = kindTitle;
  /** A new copy comes first, and what is shown stays: the pressed button may be in the last one. */
  protected readonly shown = linkedSignal<readonly Worksheet[], readonly Worksheet[]>({
    source: () => this.sheets() ?? [],
    computation: (sheets, previous) => {
      const before = new Set(previous?.value.map(({ id }) => id));
      const last = sheets.reduce((found, { id }, index) => (before.has(id) ? index : found), -1);
      return sheets.slice(0, Math.max(SHOWN_AT_FIRST, last + 1));
    },
  });
  protected readonly hidden = computed(() => (this.sheets()?.length ?? 0) - this.shown().length);
  /** A new teacher sees no empty list; once it was there, it stays: the focus may need it. */
  protected readonly visible = linkedSignal<boolean, boolean>({
    source: () => !!this.sheets()?.length,
    computation: (some, previous) => some || !!previous?.value,
  });
  protected readonly busy = signal(false);
  protected readonly error = signal('');

  /** «Показати всі» goes away: go on from the first of those it showed. */
  protected showAll(list: HTMLElement): void {
    const first = this.shown().length;
    this.shown.set(this.sheets() ?? []);
    setTimeout(() => list.querySelectorAll<HTMLElement>('.saved-title')[first]?.focus());
  }

  protected async duplicate(sheet: Worksheet, event: Event): Promise<void> {
    if (this.busy()) return;
    // The second tap of a double tap must not make another copy.
    swallowTapBurst(this.document, event);
    this.busy.set(true);
    this.error.set('');
    // A late message must not reach another page.
    const owner = this.status.owner();
    try {
      await this.repo.duplicate(sheet.id);
      this.status.note(`Копію завдання «${sheet.title}» створено.`, owner);
    } catch (error) {
      this.error.set(saveErrorMessage(error, 'Не вдалося створити копію завдання.'));
    } finally {
      this.busy.set(false);
    }
  }

  /** `dialog` stays open until the delete is done, so a double click cannot reach what is under it. */
  protected async remove(sheet: Worksheet, event: Event, dialog: HTMLDialogElement): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    const restoreFocus = rememberRemovalFocus(event.target, '.saved-card', '#saved-worksheets');
    const owner = this.status.owner();
    let deleted = false;
    try {
      const undo = await this.repo.delete(sheet.id);
      deleted = true;
      this.status.announce(`Завдання «${sheet.title}» видалено.`, owner, undo);
    } catch (error) {
      this.error.set(saveErrorMessage(error, 'Не вдалося видалити завдання.'));
    } finally {
      this.busy.set(false);
      dialog.close();
      if (deleted) {
        swallowClicksBriefly();
        restoreFocus();
      }
    }
  }
}
