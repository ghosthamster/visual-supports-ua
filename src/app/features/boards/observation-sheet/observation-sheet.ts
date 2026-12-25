import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { HideBrokenPicture } from '../../../core/hide-broken-picture';
import type { Board } from '../../../core/models';
import type { SymbolImageMap, SymbolLabelMap } from '../board-ui.types';
import { PrintSheet } from '../print-sheet/print-sheet';
import {
  HEAD_ROW_MM,
  KEY_MM,
  layOutObservation,
  NOTE_LINE_MM,
  NOTES_TITLE_MM,
  OBSERVATION_MARKS,
  observationSteps,
  type ObservationDays,
} from './observation-layout';

/**
 * «Аркуш спостереження» of a schedule, for the adult: a row for each step, a column for each day, and
 * empty cells to mark by hand. Only paper: the app asks for no marks and stores none. Every page is a
 * sheet of its own with its own table head, so no browser has to break the table.
 */
@Component({
  selector: 'app-observation-sheet',
  imports: [HideBrokenPicture, PrintSheet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './observation-sheet.scss',
  template: `
    @let sheet = layout();
    @for (page of sheet.pages; track $index; let last = $last) {
      <app-print-sheet
        [attribution]="attribution()"
        [owner]="owner()"
        [showCutMarks]="false"
        [showVelcroDots]="false"
        [matchPrintLayout]="true"
        [isLast]="last"
      >
        <header [style.height.mm]="sheet.titleMm">
          <p>
            Аркуш спостереження
            @if (sheet.pages.length > 1) {
              <span>· {{ $index + 1 }} з {{ sheet.pages.length }}</span>
            }
          </p>
          <h2 [style.font-size.pt]="sheet.titlePt">{{ board().title }}</h2>
        </header>
        <ul class="key" aria-label="Позначки" [style.height.mm]="keyMm">
          @for (item of marks; track item.mark) {
            <li>
              <b>{{ item.mark }}</b> {{ item.meaning }}
            </li>
          }
        </ul>
        <table>
          <colgroup>
            <col [style.width.mm]="sheet.stepMm" />
            @for (day of dayList(); track day) {
              <col [style.width.mm]="sheet.dayMm" />
            }
          </colgroup>
          <thead>
            <tr [style.height.mm]="headMm">
              <th scope="col">Крок</th>
              @for (day of dayList(); track day) {
                <th scope="col" class="day" [attr.aria-label]="'Дата, день ' + (day + 1)">Дата</th>
              }
            </tr>
          </thead>
          <tbody>
            @for (row of page.rows; track row.number) {
              <tr [style.height.mm]="row.heightMm">
                <th scope="row">
                  <span class="step">
                    <span class="number">{{ row.number }}</span>
                    <span class="picture">
                      @if (symbolImages()[row.symbolId]; as image) {
                        <img appHideBroken crossorigin="anonymous" [src]="image" alt="" />
                      }
                    </span>
                    <span class="word" [style.font-size.pt]="row.pt">{{ row.text }}</span>
                  </span>
                </th>
                @for (day of dayList(); track day) {
                  <td></td>
                }
              </tr>
            }
          </tbody>
        </table>
        @if (page.noteLines) {
          <section>
            <h3 [style.height.mm]="notesTitleMm">Нотатки</h3>
            @for (line of lines(page.noteLines); track line) {
              <div class="note-line" [style.height.mm]="noteLineMm"></div>
            }
          </section>
        }
      </app-print-sheet>
    }
  `,
})
export class ObservationSheet {
  readonly board = input.required<Board>();
  readonly days = input<ObservationDays>(5);
  readonly symbolImages = input<SymbolImageMap>({});
  readonly symbolLabels = input<SymbolLabelMap>({});
  readonly attribution = input('');
  /** The child's name, when the adult wants it on paper. */
  readonly owner = input('');

  protected readonly marks = OBSERVATION_MARKS;
  protected readonly keyMm = KEY_MM;
  protected readonly headMm = HEAD_ROW_MM;
  protected readonly notesTitleMm = NOTES_TITLE_MM;
  protected readonly noteLineMm = NOTE_LINE_MM;
  protected readonly lines = (count: number) => Array.from({ length: count }, (_, i) => i);
  protected readonly dayList = computed(() => this.lines(this.days()));
  protected readonly layout = computed(() =>
    layOutObservation(
      this.board(),
      observationSteps(this.board().items, this.symbolLabels()),
      this.days(),
      this.attribution(),
    ),
  );
}
