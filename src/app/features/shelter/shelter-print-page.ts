import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  DOCUMENT,
  ElementRef,
  inject,
  signal,
  viewChildren,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { ARASAAC_ATTRIBUTION, type SymbolRecord } from '../../core/models';
import { BoardRepository } from '../../core/services/board-repository';
import { ScaleRepository } from '../../core/services/scale-repository';
import { SettingsService } from '../../core/services/settings.service';
import { ShelterPackService } from '../../core/services/shelter-pack.service';
import { StoryRepository } from '../../core/services/story-repository';
import { SymbolLibraryService } from '../../core/services/symbol-library.service';
import { TalkBoardRepository } from '../../core/services/talk-board-repository';
import { SHELTER_SLOTS, type ShelterSlot, shelterSlotId } from '../../core/shelter-pack';
import { BoardPrintPages } from '../boards/board-print-pages/board-print-pages';
import { isLandscapeBoard, sheetCountLabel } from '../boards/print-layout';
import { PrintSheet } from '../boards/print-sheet/print-sheet';
import { ScalePoster } from '../scales/scale-poster';
import { STORY_PAGES_PER_SHEET, type StoryPagesPerSheet } from '../stories/story-pages';
import { StorySheets } from '../stories/story-sheets';
import { TalkPrint } from '../talk/talk-print';
import { shelterPrintBoard, type ShelterPrintItems, shelterSheetCount } from './shelter-print';
import { shelterSymbolIds } from './shelter-readiness';
import { fitPaperToScreen } from '../boards/print-sheet/fit-paper';

const ROLE: Record<ShelterSlot, string> = {
  board: 'Розклад',
  talk: 'Дошка спілкування',
  scale: 'Шкала',
  story0: 'Історія 1',
  story1: 'Історія 2',
};

interface PrintPart {
  readonly slot: ShelterSlot;
  readonly role: string;
  readonly title: string;
  readonly sheets: number;
}

/** `/shelter/print`: the whole shelter pack, or the ticked parts of it, as one print job. */
@Component({
  selector: 'app-shelter-print-page',
  imports: [BoardPrintPages, PrintSheet, RouterLink, ScalePoster, StorySheets, TalkPrint],
  templateUrl: './shelter-print-page.html',
  styleUrl: './shelter-print-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[attr.data-first]': 'firstOrientation()' },
})
export class ShelterPrintPage {
  private readonly packs = inject(ShelterPackService);
  private readonly boards = inject(BoardRepository);
  private readonly talks = inject(TalkBoardRepository);
  private readonly scales = inject(ScaleRepository);
  private readonly stories = inject(StoryRepository);
  private readonly library = inject(SymbolLibraryService);
  private readonly settings = inject(SettingsService);
  private readonly document = inject(DOCUMENT);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly destroyRef = inject(DestroyRef);
  private readonly storySheets = viewChildren(StorySheets);

  protected readonly perSheetOptions = STORY_PAGES_PER_SHEET;
  protected readonly loading = signal(true);
  protected readonly failed = signal(false);
  protected readonly items = signal<ShelterPrintItems>({});
  protected readonly imageMap = signal<Map<string, string>>(new Map());
  protected readonly images = computed(() => Object.fromEntries(this.imageMap()));
  protected readonly labels = signal<Record<string, string>>({});
  protected readonly attribution = signal(ARASAAC_ATTRIBUTION);
  protected readonly perSheet = signal<StoryPagesPerSheet>(2);
  private readonly skipped = signal<ReadonlySet<ShelterSlot>>(new Set());

  /** Everything the pack holds now; a slot that is empty or points at a deleted item is left out. */
  protected readonly parts = computed<PrintPart[]>(() => {
    const items = this.items();
    return SHELTER_SLOTS.flatMap((slot) => {
      const item = items[slot];
      if (!item) return [];
      const sheets = shelterSheetCount(slot, items, this.perSheet());
      return [{ slot, role: ROLE[slot], title: item.title, sheets }];
    });
  });
  protected readonly printed = computed(() =>
    this.parts().filter((part) => part.sheets > 0 && !this.skipped().has(part.slot)),
  );
  protected readonly hasStories = computed(() =>
    this.printed().some((part) => part.slot === 'story0' || part.slot === 'story1'),
  );
  protected readonly summary = computed(() => {
    const count = this.printed().reduce((sum, part) => sum + part.sheets, 0);
    return count ? `Разом: ${sheetCountLabel(count)} A4.` : 'Нічого не вибрано.';
  });
  protected readonly boardLandscape = computed(() => {
    const board = this.items().board;
    return !!board && isLandscapeBoard(board);
  });
  /** The document starts on the first sheet's named page, or Chromium adds a blank one before it. */
  protected readonly firstOrientation = computed(() => {
    const first = this.printed()[0];
    if (!first) return null;
    return first.slot === 'board' && this.boardLandscape() ? 'landscape' : 'portrait';
  });
  /** Stories whose text would be cut off, with the page numbers. */
  protected readonly overflow = computed(() =>
    this.storySheets().flatMap((sheets) => {
      const pages = sheets.overflowingPages();
      return pages.length ? [{ title: sheets.story().title, pages: pages.join(', ') }] : [];
    }),
  );

  constructor() {
    fitPaperToScreen();
    void this.load();
  }

  protected isPicked(part: PrintPart): boolean {
    return part.sheets > 0 && !this.skipped().has(part.slot);
  }

  protected toggle(slot: ShelterSlot, checked: boolean): void {
    const next = new Set(this.skipped());
    if (checked) next.delete(slot);
    else next.add(slot);
    this.skipped.set(next);
  }

  protected setPerSheet(value: string): void {
    const found = STORY_PAGES_PER_SHEET.find((option) => String(option) === value);
    if (found) this.perSheet.set(found);
  }

  protected async print(): Promise<void> {
    const images = this.element.nativeElement.querySelectorAll('img');
    await Promise.allSettled([
      this.document.fonts?.ready,
      ...Array.from(images, (image) => image.decode?.()),
    ]);
    if (this.destroyRef.destroyed) return;
    const warned = this.overflow().length > 0;
    for (const sheets of this.storySheets()) sheets.checkOverflow();
    // Found only now (a late font): show the warning first. A second click prints anyway.
    if (this.overflow().length > 0 && !warned) return;
    this.document.defaultView?.print();
  }

  private async load(): Promise<void> {
    try {
      const pack = await this.packs.read();
      const get = <T>(slot: ShelterSlot, read: (id: string) => Promise<T | undefined>) => {
        const id = shelterSlotId(pack, slot);
        return id ? read(id) : Promise.resolve(undefined);
      };
      const [board, talk, scale, story0, story1, attribution] = await Promise.all([
        get('board', (id) => this.boards.get(id)),
        get('talk', (id) => this.talks.get(id)),
        get('scale', (id) => this.scales.get(id)),
        get('story0', (id) => this.stories.get(id)),
        get('story1', (id) => this.stories.get(id)),
        this.settings.load().then(
          (settings) => settings.attributionText,
          () => ARASAAC_ATTRIBUTION,
        ),
      ]);
      const stories = [story0, story1].flatMap((story) => (story ? [story] : []));
      const ids = shelterSymbolIds({ board, talk, scale, stories });
      const found = await Promise.all(ids.map((id) => this.library.get(id)));
      if (this.destroyRef.destroyed) return;
      const records = new Map(found.flatMap((r) => (r ? [[r.id, r] as const] : [])));
      this.showPictures(records);
      this.attribution.set(attribution);
      this.items.set({
        board: board && shelterPrintBoard(board, records),
        talk,
        scale,
        story0,
        story1,
      });
    } catch {
      this.failed.set(true);
    } finally {
      this.loading.set(false);
    }
  }

  private showPictures(records: ReadonlyMap<string, SymbolRecord>): void {
    const urls = new Map<string, string>();
    for (const record of records.values()) {
      urls.set(record.id, this.library.acquireObjectUrl(record));
      if (record.imageBlob) {
        this.destroyRef.onDestroy(() => this.library.releaseObjectUrl(record.id));
      }
    }
    this.imageMap.set(urls);
    this.labels.set(Object.fromEntries([...records.values()].map((r) => [r.id, r.labelUk])));
  }
}
