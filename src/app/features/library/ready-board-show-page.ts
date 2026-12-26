import { Location } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  inject,
  Injectable,
  ViewEncapsulation,
} from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { shownAddress } from '../../core/bundled-pictures';
import { stamped } from '../../core/content-edit';
import { ARASAAC_ATTRIBUTION, type Board, type SymbolRecord } from '../../core/models';
import { LEAVE_SHOW, leaveToReadyPage } from '../../core/ready-page';
import { ArasaacClient } from '../../core/services/arasaac-client';
import { BoardDeletedError, BoardRepository, newBoard } from '../../core/services/board-repository';
import { SettingsService } from '../../core/services/settings.service';
import { SymbolLibraryService } from '../../core/services/symbol-library.service';
import { resolveVocabularyEntry } from '../card-sets/card-sets.data';
import { BoardShowPage } from '../editor/board-show-page';
import { fillBoard, pinnedId } from './board-template.service';
import { findBoardTemplate } from './ready-boards';

/**
 * A ready board as a copy of it would look, kept only in memory. Show mode reads it and stores its
 * ticks, tokens and choices here with the same checks as in the database.
 */
@Injectable()
export class ReadyBoardRepository extends BoardRepository {
  private readonly appSettings = inject(SettingsService);
  private readonly client = inject(ArasaacClient);
  /** By the id on the cards, which is the word itself. The pictures come by address. */
  readonly pictures = new Map<string, SymbolRecord>();
  private board?: Board;

  override async get(id: string): Promise<Board | undefined> {
    if (this.board?.id === id) return this.board;
    const template = findBoardTemplate(id);
    if (!template) return undefined;
    const settings = await this.appSettings.loadForReadyItem();
    this.board = fillBoard(
      { ...newBoard(template.type, settings), id },
      template,
      ({ word }) => word,
    );
    for (const { word } of [...template.steps, ...(template.reward ? [template.reward] : [])]) {
      const arasaacId = pinnedId(word)!;
      const imageUrl = this.client.imageUrl(arasaacId, settings);
      const labelUk = resolveVocabularyEntry(word)!.uk;
      this.pictures.set(word, {
        id: word,
        source: 'arasaac',
        sourceId: String(arasaacId),
        labelUk,
        keywords: [labelUk],
        imageUrl,
        attribution: ARASAAC_ATTRIBUTION,
        lastUsedAt: 0,
      });
      // The next steps need no network then: the connection may be gone by the time they are shown.
      const image = new Image();
      image.crossOrigin = 'anonymous';
      image.src = shownAddress(imageUrl);
    }
    return this.board;
  }

  protected override async update(id: string, patch: (stored: Board) => Board): Promise<Board> {
    if (this.board?.id !== id) throw new BoardDeletedError();
    return (this.board = stamped(this.board, patch(this.board)));
  }
}

/** What show mode asks the picture library for. */
@Injectable()
class ReadyBoardPictures implements Pick<
  SymbolLibraryService,
  'get' | 'acquireObjectUrl' | 'releaseObjectUrl'
> {
  private readonly board = inject(ReadyBoardRepository);
  /** Knows where to show a picture from, and replaces one that does not load. */
  private readonly library = inject(SymbolLibraryService, { skipSelf: true });

  async get(id: string): Promise<SymbolRecord | undefined> {
    return this.board.pictures.get(id);
  }

  acquireObjectUrl(symbol: SymbolRecord): string {
    return this.library.acquireObjectUrl(symbol);
  }

  releaseObjectUrl(): void {
    // An address needs no release.
  }
}

/** `/templates/<id>/show`: show mode of a ready board without a copy. Every visit starts anew. */
@Component({
  selector: 'app-ready-board-show-page',
  imports: [BoardShowPage],
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [
    ReadyBoardRepository,
    { provide: BoardRepository, useExisting: ReadyBoardRepository },
    { provide: SymbolLibraryService, useClass: ReadyBoardPictures },
    {
      provide: LEAVE_SHOW,
      useFactory: () => {
        const [location, router, route] = [
          inject(Location),
          inject(Router),
          inject(ActivatedRoute),
        ];
        return () =>
          leaveToReadyPage(location, router, ['/templates', route.snapshot.paramMap.get('id')!]);
      },
    },
  ],
  template: `<app-board-show-page />`,
  encapsulation: ViewEncapsulation.None,
  // A child who drags the list down at its top would reload the page, and the ticks are nowhere else.
  styles: `
    html:has(app-ready-board-show-page) {
      overscroll-behavior: none;
    }
  `,
})
export class ReadyBoardShowPage {}
