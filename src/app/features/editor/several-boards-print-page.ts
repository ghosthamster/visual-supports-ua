import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  signal,
  ViewEncapsulation,
} from '@angular/core';
import { Location } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ARASAAC_ATTRIBUTION, type Board, type PaperSize } from '../../core/models';
import { BoardRepository } from '../../core/services/board-repository';
import { SettingsService } from '../../core/services/settings.service';
import { SymbolLibraryService } from '../../core/services/symbol-library.service';
import { BoardPrintPages } from '../boards/board-print-pages/board-print-pages';
import { MissingPicturesNote } from '../boards/missing-pictures';
import { PrintHint } from '../boards/print-hint/print-hint';
import {
  boardPaper,
  buildBoardsPrintPages,
  isLandscapeBoard,
  PAPER_LABEL,
  printsTicks,
  sheetCountLabel,
} from '../boards/print-layout';
import { fitPaperToScreen } from '../boards/print-sheet/fit-paper';
import { printWhenReady } from '../boards/print-sheet/print-when-ready';
import type { ChooseBoards } from '../library/print-several';
import { boardSymbolIds, withEmptySlots } from './board-pictures';
import { printedName } from './printed-name';

interface Job {
  /** Ready to draw, in the order of the address. */
  readonly boards: readonly Board[];
  /** The one paper of the whole job. */
  readonly paper: PaperSize;
  /** Boards that have nothing to print. */
  readonly empty: readonly Board[];
  /** How many boards of the address are not on this device. */
  readonly missing: number;
  /** Boards set to another paper than the job's. */
  readonly reduced: readonly Board[];
  readonly small: readonly Board[];
  readonly images: Record<string, string>;
  readonly labels: Record<string, string>;
}

/** A token board prints its places and pieces even before the reward is chosen. */
const hasCards = (board: Board) =>
  board.type === 'token' || board.items.some((item) => item.symbolId);

/**
 * `/board/print?id=…&id=…`: several saved boards as one print job, each as its own print page lays
 * it out. A job has one paper: the boards' own when they agree, else A4.
 */
@Component({
  selector: 'app-several-boards-print-page',
  imports: [BoardPrintPages, MissingPicturesNote, PrintHint, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  host: { '[attr.data-paper]': 'job()?.paper' },
  styleUrl: './board-print-page.scss',
  template: `
    <div class="print-tools no-print">
      <h1>Друк кількох дошок</h1>
      <button class="vs-btn vs-btn--secondary" type="button" (click)="goBack()">← Назад</button>
      @if (job()?.boards?.length) {
        <label
          ><input
            type="checkbox"
            [checked]="cutMarks()"
            (change)="cutMarks.set(!cutMarks())"
          />Мітки обрізання</label
        >
        <label
          ><input type="checkbox" [checked]="velcro()" (change)="velcro.set(!velcro())" />Місця для
          липучок</label
        >
        @if (hasTicks()) {
          <label
            ><input type="checkbox" [checked]="ticks()" (change)="ticks.set(!ticks())" />Позначки
            виконаного</label
          >
        }
        @if (hasNames()) {
          <label
            ><input
              type="checkbox"
              [checked]="names.on()"
              (change)="names.set(!names.on())"
            />Надрукувати ім’я дитини</label
          >
        }
        <button type="button" class="vs-btn" aria-describedby="print-hint" (click)="print()">
          Друкувати
        </button>
      }
      <p role="status">{{ summary() }}</p>
      @if (failed()) {
        <p role="alert">Не вдалося відкрити дошки. Оновіть сторінку.</p>
      }
      @if (job(); as job) {
        @if (job.missing) {
          <p>Дошок, яких уже немає на цьому пристрої: {{ job.missing }}. Їх пропущено.</p>
        }
        @if (job.empty.length) {
          <p>Ще немає карток, тому пропущено: {{ quoted(job.empty) }}.</p>
        }
        @if (job.reduced.length) {
          <p>
            Дошки для A3 тут зменшено до A4: {{ quoted(job.reduced) }}. Щоб надрукувати їх на A3,
            натисніть «Друк» на картці дошки.
          </p>
        }
        @if (job.small.length) {
          <p>Картки дошок для A5 не зміняться, але аркуші будуть A4: {{ quoted(job.small) }}.</p>
        }
        @if (hasLandscape()) {
          <p>Широкі дошки надрукуються боком, щоб усі аркуші були книжкові.</p>
        }
        @if (job.boards.length) {
          <app-print-hint [paper]="paperLabel()" orientation="portrait" />
          <app-missing-pictures-note />
        } @else {
          <a class="vs-btn" routerLink="/">До моїх дошок</a>
        }
      }
    </div>
    @if (job(); as job) {
      @for (board of job.boards; track board.id) {
        <div class="board">
          <h2 class="no-print">
            {{ board.title }}
            @if (names.of(board); as name) {
              <span>— {{ name }}</span>
            }
          </h2>
          <app-board-print-pages
            [boards]="[board]"
            [sharedPage]="true"
            [class.landscape]="isLandscape(board)"
            [symbolImages]="job.images"
            [symbolLabels]="job.labels"
            [attribution]="attribution()"
            [owner]="names.onSheet(board)"
            [class.no-cuts]="!cutMarks()"
            [showCutMarks]="cutMarks()"
            [showVelcroDots]="velcro()"
            [showTicks]="ticks()"
          />
        </div>
      }
    }
  `,
})
export class SeveralBoardsPrintPage {
  private readonly repository = inject(BoardRepository);
  private readonly library = inject(SymbolLibraryService);
  private readonly settings = inject(SettingsService);
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly canGoBack = !!this.router.currentNavigation()?.previousNavigation;
  private generation = 0;
  /** Pictures whose addresses this page holds. */
  private held: string[] = [];

  protected readonly job = signal<Job | undefined>(undefined);
  protected readonly failed = signal(false);
  protected readonly attribution = signal(ARASAAC_ATTRIBUTION);
  protected readonly cutMarks = signal(true);
  protected readonly velcro = signal(true);
  protected readonly ticks = signal(true);
  protected readonly hasTicks = computed(() => !!this.job()?.boards.some(printsTicks));
  protected readonly names = printedName();
  protected readonly hasNames = computed(() => !!this.job()?.boards.some(this.names.of));
  protected readonly isLandscape = isLandscapeBoard;
  protected readonly hasLandscape = computed(() => !!this.job()?.boards.some(isLandscapeBoard));
  protected readonly paperLabel = computed(() => PAPER_LABEL[this.job()?.paper ?? 'a4']);
  protected readonly summary = computed(() => {
    const job = this.job();
    if (!job) return this.failed() ? '' : 'Готуємо дошки до друку…';
    if (!job.boards.length) return 'Немає що друкувати.';
    const sheets = sheetCountLabel(buildBoardsPrintPages(job.boards).length);
    return `Дошок: ${job.boards.length}, разом ${sheets} ${this.paperLabel()}.`;
  });
  protected readonly print = printWhenReady();

  constructor() {
    fitPaperToScreen();
    inject(ActivatedRoute)
      .queryParamMap.pipe(takeUntilDestroyed())
      .subscribe((params) => void this.load(params.getAll('id')));
    inject(DestroyRef).onDestroy(() => {
      this.generation++;
      this.hold([]);
    });
  }

  /** Boards of several children often share a title, so the name tells them apart. */
  protected quoted(boards: readonly Board[]): string {
    return boards
      .map((board) => {
        const name = this.names.of(board);
        return `«${board.title}»${name && ` (${name})`}`;
      })
      .join(', ');
  }

  /** The home page then has the same boards ticked again. */
  protected goBack(): void {
    if (this.canGoBack) this.location.back();
    else {
      const info: ChooseBoards = 'choose-boards';
      void this.router.navigate(['/'], { replaceUrl: true, info });
    }
  }

  private async load(asked: readonly string[]): Promise<void> {
    const generation = ++this.generation;
    this.job.set(undefined);
    this.failed.set(false);
    try {
      // The address may be typed or damaged: an id is only looked up, never shown.
      const ids = [...new Set(asked.filter(Boolean))];
      const [found, attribution] = await Promise.all([
        Promise.all(ids.map((id) => this.repository.get(id))),
        this.settings.load().then(
          ({ attributionText }) => attributionText,
          () => ARASAAC_ATTRIBUTION,
        ),
      ]);
      const stored = found.filter((board) => !!board);
      const symbolIds = [...new Set(stored.flatMap((board) => [...boardSymbolIds(board)]))];
      const records = (await Promise.all(symbolIds.map((id) => this.library.get(id)))).filter(
        (record) => !!record,
      );
      if (generation !== this.generation) return;

      const known = new Set(records.map(({ id }) => id));
      const drawn = stored.map((board) =>
        withEmptySlots(board, ({ symbolId }) => !!symbolId && !known.has(symbolId)),
      );
      const boards = drawn.filter(hasCards);
      const papers = new Set(boards.map(boardPaper));
      const paper = papers.size === 1 ? [...papers][0] : 'a4';
      const others = boards.filter((board) => boardPaper(board) !== paper);
      const images = Object.fromEntries(
        records.map((record) => [record.id, this.library.acquireObjectUrl(record)]),
      );
      this.hold(records.filter(({ imageBlob }) => imageBlob).map(({ id }) => id));
      this.attribution.set(attribution);
      this.job.set({
        // An A5 sheet keeps its size on A4; an A3 one does not fit there.
        boards: boards.map((board) =>
          paper === 'a4' && boardPaper(board) === 'a3'
            ? { ...board, style: { ...board.style, paperSize: 'a4' } }
            : board,
        ),
        paper,
        empty: drawn.filter((board) => !hasCards(board)),
        missing: ids.length - stored.length,
        reduced: others.filter((board) => boardPaper(board) === 'a3'),
        small: others.filter((board) => boardPaper(board) === 'a5'),
        images,
        labels: Object.fromEntries(records.map(({ id, labelUk }) => [id, labelUk])),
      });
    } catch {
      if (generation === this.generation) this.failed.set(true);
    }
  }

  /** Lets go of the last job's pictures. The new ones are already taken, so shared ones stay. */
  private hold(ids: string[]): void {
    for (const id of this.held) this.library.releaseObjectUrl(id);
    this.held = ids;
  }
}
