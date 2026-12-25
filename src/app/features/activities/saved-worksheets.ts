import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  linkedSignal,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { rememberRemovalFocus, swallowClicksBriefly } from '../../core/removal-focus';
import { RevealAlert } from '../../core/reveal-alert';
import { RemovalStatus } from '../../core/services/removal-status';
import { WorksheetRepository } from '../../core/services/worksheet-repository';
import { saveErrorMessage } from '../../core/storage-errors';
import { UndoOffer } from '../../core/undo-offer';
import { kindTitle, type Worksheet } from '../../core/worksheet';

/** The list stands above the page's settings, so it starts short. */
const SHOWN_AT_FIRST = 4;

/** «Мої завдання»: the worksheets saved under a name. */
@Component({
  selector: 'app-saved-worksheets',
  imports: [RevealAlert, RouterLink, UndoOffer],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './saved-worksheets.html',
  styleUrl: './saved-worksheets.scss',
})
export class SavedWorksheets {
  private readonly repo = inject(WorksheetRepository);
  private readonly status = inject(RemovalStatus);

  /** Undefined when they could not be read. */
  readonly sheets = input.required<readonly Worksheet[] | undefined>();
  readonly failed = input(false);

  protected readonly kindTitle = kindTitle;
  protected readonly all = signal(false);
  protected readonly shown = computed(() => {
    const sheets = this.sheets() ?? [];
    return this.all() ? sheets : sheets.slice(0, SHOWN_AT_FIRST);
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
    this.all.set(true);
    setTimeout(() => list.querySelectorAll<HTMLElement>('.saved-title')[first]?.focus());
  }

  protected async duplicate(sheet: Worksheet): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    // A late message must not reach another page.
    const owner = this.status.owner();
    try {
      await this.repo.duplicate(sheet.id);
      swallowClicksBriefly(); // The second click of a double click must not make another copy.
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
