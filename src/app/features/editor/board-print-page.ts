import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
  ViewEncapsulation,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import {
  ARASAAC_ATTRIBUTION,
  PAPER_SIZES,
  type BoardStyle,
  type PaperSize,
  type PrintFormat,
} from '../../core/models';
import { SettingsService } from '../../core/services/settings.service';
import {
  BoardPrintPages,
  boardPaper,
  isLandscapeBoard,
  PAPER_LABEL,
  PAPER_PAGE_MM,
  oneSheetSchedule,
  paperScale,
  type BoardPrintLayout,
  printableCards,
  printsTicks,
  workbookMaxCopies,
  STRIP_HEIGHT_MM,
  STRIP_WIDTH_MM,
} from '../boards';
import { MyDaySheet } from '../boards/my-day-sheet/my-day-sheet';
import { ObservationSheet } from '../boards/observation-sheet/observation-sheet';
import {
  OBSERVATION_DAYS,
  type ObservationDays,
} from '../boards/observation-sheet/observation-layout';
import { PrintHint } from '../boards/print-hint/print-hint';
import { BoardLoadState } from './board-load-state';
import { BoardSession } from './board-session';
import { printedName } from './printed-name';
import { fitPaperToScreen } from '../boards/print-sheet/fit-paper';
import { printWhenReady } from '../boards/print-sheet/print-when-ready';

/** What a schedule can print. */
const PRINTED_SHEETS = ['board', 'myDay', 'observation'] as const;
type PrintedSheet = (typeof PRINTED_SHEETS)[number];

@Component({
  selector: 'app-board-print-page',
  imports: [BoardLoadState, BoardPrintPages, MyDaySheet, ObservationSheet, PrintHint],
  providers: [BoardSession],
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  host: { '(window:beforeunload)': 'session.guardUnload($event)' },
  styleUrl: './board-print-page.scss',
  template: `
    @if (session.preview(); as board) {
      <h1 class="sr-only no-print">Друк дошки «{{ board.title }}»</h1>
      <div class="print-tools no-print">
        <button class="vs-btn vs-btn--secondary" type="button" (click)="session.goBack()">
          ← Назад
        </button>
        @if (sheet() === 'board') {
          <label
            ><input
              type="checkbox"
              [checked]="cutMarks()"
              (change)="cutMarks.set(!cutMarks())"
            />Мітки обрізання</label
          >
          <label
            ><input type="checkbox" [checked]="velcro()" (change)="velcro.set(!velcro())" />Місця
            для липучок</label
          >
          @if (printsTicks(board)) {
            <label
              ><input type="checkbox" [checked]="ticks()" (change)="ticks.set(!ticks())" />Позначки
              виконаного</label
            >
          }
        }
        @if (names.of(board)) {
          <label
            ><input
              type="checkbox"
              [checked]="names.on()"
              (change)="names.set(!names.on())"
            />Надрукувати ім’я дитини</label
          >
        }
        <button
          type="button"
          class="vs-btn"
          [disabled]="attribution() === undefined"
          aria-describedby="print-hint"
          (click)="print()"
        >
          Друкувати
        </button>
        <app-print-hint
          [paper]="paperLabel()"
          [orientation]="landscape() ? 'landscape' : 'portrait'"
        />
      </div>
      @if (board.type === 'schedule' && hasCards()) {
        <div class="print-options no-print">
          <label>
            Що друкувати
            <select class="vs-control" #what (change)="setSheet(what.value)">
              <option value="board">Розклад для дитини</option>
              <option value="myDay" [selected]="sheet() === 'myDay'">
                «Мій день» — розповісти батькам
              </option>
              <option value="observation" [selected]="sheet() === 'observation'">
                Аркуш спостереження
              </option>
            </select>
          </label>
          @if (sheet() === 'myDay') {
            <small>
              Позначте ручкою, що дитина сьогодні робила, і допишіть слово, якщо треба. Вдома
              роздивіться малюнки разом і розпитайте про них.
            </small>
          } @else if (sheet() === 'observation') {
            <label>
              Скільки днів
              <select class="vs-control" #days (change)="setDays(days.value)">
                @for (count of dayChoices; track count) {
                  <option [value]="count" [selected]="count === observationDays()">
                    {{ count }}
                  </option>
                }
              </select>
            </label>
            <small>
              Позначайте ручкою, як дитина робить кожен крок. Застосунок цих позначок не зберігає.
            </small>
          }
        </div>
      }
      @if (board.type !== 'week' && sheet() === 'board') {
        <div class="print-options no-print">
          <label>
            Формат друку
            <select
              class="vs-control"
              #format
              [value]="board.style.printFormat ?? 'a4'"
              (change)="setFormat(format.value)"
            >
              <option value="a4">Аркуш (A4, A5 або A3)</option>
              <option value="workbook">Смужка для зошита</option>
              <option value="whiteboard">Для дошки (великий)</option>
            </select>
          </label>
          @if (!board.style.printFormat || board.style.printFormat === 'a4') {
            <label>
              Розмір паперу
              <select class="vs-control" #paper (change)="setPaper(paper.value)">
                @for (option of papers; track option.value) {
                  <option
                    [value]="option.value"
                    [selected]="option.value === (board.style.paperSize ?? 'a4')"
                  >
                    {{ option.label }}
                  </option>
                }
              </select>
            </label>
            <small>{{ paperNote() }}</small>
            @if (board.type === 'firstThen') {
              <label>
                <input
                  type="checkbox"
                  #fill
                  [checked]="board.style.fitSheet !== false"
                  (change)="update({ fitSheet: fill.checked })"
                />
                Картки на весь аркуш
              </label>
            } @else if (oneSheet(); as layout) {
              <label>
                <input
                  type="checkbox"
                  #fit
                  [checked]="board.style.fitSheet"
                  aria-describedby="one-sheet-note"
                  (change)="update({ fitSheet: fit.checked })"
                />
                Усі кроки на одному аркуші
              </label>
              <small id="one-sheet-note">{{ oneSheetNote(layout) }}</small>
            }
          }
          @switch (board.style.printFormat) {
            @case ('workbook') {
              <label>
                Кількість копій на аркуші
                <select
                  class="vs-control"
                  #copies
                  (change)="update({ printCopies: +copies.value || undefined })"
                >
                  <option
                    value=""
                    [selected]="!board.style.printCopies || board.style.printCopies > maxCopies()"
                  >
                    Автоматично ({{ maxCopies() }})
                  </option>
                  @for (n of copyChoices(); track n) {
                    <option [value]="n" [selected]="n === board.style.printCopies">{{ n }}</option>
                  }
                </select>
              </label>
              <small>{{ stripWidth }} × {{ stripHeights[board.type] }} мм</small>
            }
            @case ('whiteboard') {
              <label>
                <input
                  type="checkbox"
                  #separate
                  [checked]="separateCards()"
                  [disabled]="!hasCards()"
                  (change)="update({ printCardMode: separate.checked ? 'cards1' : 'board' })"
                />
                Кожна картка окремо
              </label>
              @if (separateCards() && cardCount() > 1) {
                <label>
                  Карток на аркуші
                  <select
                    class="vs-control"
                    #perSheet
                    [value]="board.style.printCardMode"
                    (change)="
                      update({ printCardMode: perSheet.value === 'cards2' ? 'cards2' : 'cards1' })
                    "
                  >
                    <option value="cards1">1</option>
                    <option value="cards2">2</option>
                  </select>
                </label>
              } @else if (!hasCards()) {
                <small>Щоб друкувати картки окремо, додайте символи.</small>
              }
            }
          }
        </div>
      }
      <!-- Outside the options: a setting that was not stored matters beside the other sheets too. -->
      @if (session.status() === 'failed') {
        <div class="print-options no-print" role="alert">
          Не вдалося зберегти формат друку.
          <button class="vs-btn" type="button" (click)="session.flush()">Повторити</button>
        </div>
      } @else if (session.status() === 'conflict') {
        <div class="print-options no-print" role="alert">
          Дошку змінено в іншій вкладці. Налаштування друку не збережено.
          <button class="vs-btn" type="button" (click)="session.reload()">Оновити дошку</button>
        </div>
      }
      @if (attribution() !== undefined && sheet() === 'observation') {
        <app-observation-sheet
          [board]="board"
          [days]="observationDays()"
          [symbolImages]="session.images()"
          [symbolLabels]="session.labels()"
          [attribution]="attribution()!"
          [owner]="names.onSheet(board)"
        />
      } @else if (attribution() !== undefined && sheet() === 'myDay') {
        <app-my-day-sheet
          [board]="board"
          [symbolImages]="session.images()"
          [symbolLabels]="session.labels()"
          [attribution]="attribution()!"
          [owner]="names.onSheet(board)"
        />
      } @else if (attribution() !== undefined) {
        <app-board-print-pages
          [boards]="[board]"
          [class.landscape]="landscape()"
          [symbolImages]="session.images()"
          [symbolLabels]="session.labels()"
          [attribution]="attribution()!"
          [owner]="names.onSheet(board)"
          [class.no-cuts]="!cutMarks()"
          [showCutMarks]="cutMarks()"
          [showVelcroDots]="velcro()"
          [showTicks]="ticks()"
        />
      }
    } @else {
      <app-board-load-state />
    }
  `,
})
export class BoardPrintPage {
  readonly session = inject(BoardSession);
  protected readonly stripWidth = STRIP_WIDTH_MM;
  protected readonly stripHeights = STRIP_HEIGHT_MM;
  protected readonly maxCopies = computed(() => workbookMaxCopies(this.session.preview()!));
  protected readonly copyChoices = computed(() =>
    Array.from({ length: this.maxCopies() }, (_, i) => i + 1),
  );
  protected readonly cardCount = computed(() => printableCards(this.session.preview()!).length);
  protected readonly hasCards = computed(() => this.cardCount() > 0);
  protected readonly separateCards = computed(
    () => this.hasCards() && (this.session.board()?.style.printCardMode ?? 'board') !== 'board',
  );
  protected readonly papers = PAPER_SIZES.map((value) => ({
    value,
    label: {
      a4: 'A4 — звичайний аркуш',
      a5: 'A5 — маленькі картки додому',
      a3: 'A3 — на стіну в класі',
    }[value],
  }));
  /** A sheet to fill in by hand instead of the board. Not a setting of the board, so never stored. */
  private readonly sheetChosen = signal<PrintedSheet>('board');
  protected readonly sheet = computed<PrintedSheet>(() =>
    this.session.preview()?.type === 'schedule' && this.hasCards() ? this.sheetChosen() : 'board',
  );
  protected readonly dayChoices = OBSERVATION_DAYS;
  protected readonly observationDays = signal<ObservationDays>(5);
  protected readonly landscape = computed(
    () => this.sheet() === 'board' && isLandscapeBoard(this.session.preview()!),
  );
  protected readonly paperLabel = computed(
    () => PAPER_LABEL[this.sheet() === 'board' ? boardPaper(this.session.preview()!) : 'a4'],
  );
  protected readonly paperNote = computed(() => {
    const board = this.session.preview()!;
    const paper = board.style.paperSize ?? 'a4';
    const { widthMm, heightMm } = PAPER_PAGE_MM[paper];
    const percent = Math.round(paperScale(paper) * 100);
    return paper === 'a4'
      ? `${PAPER_LABEL[paper]}: ${widthMm} × ${heightMm} мм`
      : `${PAPER_LABEL[paper]}: ${widthMm} × ${heightMm} мм, картки ${percent}% від A4`;
  });
  /** Offered only where it saves paper. */
  protected readonly oneSheet = computed(() => oneSheetSchedule(this.session.preview()!));
  protected oneSheetNote({ columns, wasScaledDown, effectiveSize }: BoardPrintLayout): string {
    const cards = wasScaledDown ? `картки зменшаться до ${effectiveSize}` : 'картки того ж розміру';
    return `Рядами по ${columns}, ${cards}`;
  }
  protected readonly attribution = signal<string | undefined>(undefined);
  protected readonly cutMarks = signal(true);
  protected readonly velcro = signal(true);
  protected readonly ticks = signal(true);
  protected readonly printsTicks = printsTicks;
  protected readonly names = printedName();
  protected readonly print = printWhenReady();

  constructor() {
    fitPaperToScreen();
    inject(SettingsService)
      .load()
      .then((settings) => this.attribution.set(settings.attributionText))
      .catch(() => this.attribution.set(ARASAAC_ATTRIBUTION));
    const params = toSignal(inject(ActivatedRoute).queryParamMap);
    let printedId: string | undefined;
    afterRenderEffect(() => {
      const id = this.session.preview()?.id;
      if (params()?.get('auto') !== '1') {
        printedId = undefined;
        return;
      }
      if (id && id !== printedId && this.attribution() !== undefined && this.names.ready()) {
        printedId = id;
        void this.print();
      }
    });
  }

  protected setSheet(value: string): void {
    this.sheetChosen.set(PRINTED_SHEETS.find((sheet) => sheet === value) ?? 'board');
  }

  protected setDays(value: string): void {
    const days = OBSERVATION_DAYS.find((count) => String(count) === value);
    if (days) this.observationDays.set(days);
  }

  protected setFormat(value: string): void {
    this.update({ printFormat: value as PrintFormat });
  }

  protected setPaper(value: string): void {
    if (PAPER_SIZES.includes(value as PaperSize)) this.update({ paperSize: value as PaperSize });
  }

  protected update(patch: Partial<BoardStyle>): void {
    // Keep missing symbols and overrides in storage, even if the preview shows an empty slot.
    const board = this.session.board()!;
    this.session.change({ ...board, style: { ...board.style, ...patch } });
  }
}

// The page for several boards ships in this chunk: Cloudflare allows no more header rules.
export { SeveralBoardsPrintPage } from './several-boards-print-page';
