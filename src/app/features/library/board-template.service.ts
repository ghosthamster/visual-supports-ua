import { inject, Injectable } from '@angular/core';
import {
  ARASAAC_ATTRIBUTION,
  type Board,
  type BoardItem,
  type SymbolRecord,
} from '../../core/models';
import { APP_DB } from '../../core/services/app-db';
import { ArasaacClient, ArasaacTimeoutError } from '../../core/services/arasaac-client';
import { BoardRepository, resizeTokens } from '../../core/services/board-repository';
import { SettingsService } from '../../core/services/settings.service';
import { pictogramId, SymbolLibraryService } from '../../core/services/symbol-library.service';
import { resolveVocabularyEntry } from '../card-sets/card-sets.data';
import type { BoardTemplate, TemplateStep } from './board-templates';

/** Pinned ARASAAC id of a vocabulary word, or undefined when the word or its pin is missing. */
export function pinnedId(word: string): number | undefined {
  return resolveVocabularyEntry(word)?.arasaacId;
}

/** The record the template itself would store: the saved image, without local library edits. */
function templateRecord(step: TemplateStep, saved: SymbolRecord): SymbolRecord {
  const labelUk = resolveVocabularyEntry(step.word)!.uk;
  const record: SymbolRecord = {
    id: saved.id,
    source: saved.source,
    sourceId: saved.sourceId,
    labelUk,
    keywords: [labelUk],
    attribution: saved.attribution,
    lastUsedAt: Date.now(),
  };
  if (saved.imageBlob) record.imageBlob = saved.imageBlob;
  if (saved.imageVersion) record.imageVersion = saved.imageVersion;
  if (saved.imageUrl) record.imageUrl = saved.imageUrl;
  return record;
}

/** A new board of the template's type with its title, steps and reward. */
export function fillBoard(
  board: Board,
  template: BoardTemplate,
  symbolId: (step: TemplateStep) => string,
): Board {
  const filled = (s: TemplateStep): Partial<BoardItem> => ({
    symbolId: symbolId(s),
    label: s.label ?? resolveVocabularyEntry(s.word)!.uk,
  });
  const next: Board = { ...board, title: template.title };
  switch (template.type) {
    case 'firstThen':
      next.items = board.items.map((item, i) => ({ ...item, ...filled(template.steps[i]) }));
      break;
    case 'token':
      next.reward = { ...board.reward!, ...filled(template.reward!) };
      return template.tokenCount ? resizeTokens(next, template.tokenCount) : next;
    default:
      next.items = template.steps.map((s) => ({ symbolId: null, done: false, ...filled(s) }));
      if (template.type === 'week') next.days = template.dayCounts?.map((count) => ({ count }));
      if (template.header) next.header = template.header;
  }
  return next;
}

@Injectable({ providedIn: 'root' })
export class BoardTemplateService {
  private readonly boards = inject(BoardRepository);
  private readonly library = inject(SymbolLibraryService);
  private readonly client = inject(ArasaacClient);
  private readonly settings = inject(SettingsService);
  private readonly db = inject(APP_DB);

  /** Creates a board from the template and returns it. Pictures are saved like picker picks. */
  async create(template: BoardTemplate, options: { childProfileId?: string } = {}): Promise<Board> {
    return (await this.prepare(template, options))();
  }

  /**
   * Saves the template's pictures (which may use the network) and returns the step that stores the
   * board. That step only writes to the database, so a caller can run it inside its own
   * transaction, together with other writes that must stand or fall with the board.
   *
   * The first picture that times out aborts `network`, and every picture still wanted keeps only
   * its address. Pass one controller to several calls to share that between them.
   */
  async prepare(
    template: BoardTemplate,
    options: { childProfileId?: string; network?: AbortController } = {},
  ): Promise<() => Promise<Board>> {
    const { skin, hair } = await this.settings.load();
    const network = options.network ?? new AbortController();
    const steps = [...template.steps, ...(template.reward ? [template.reward] : [])];
    const records = new Map<TemplateStep, SymbolRecord>();
    await Promise.all(
      steps.map(async (s) => records.set(s, await this.saveSymbol(s, { skin, hair }, network))),
    );

    return () =>
      this.boards.create(
        template.type,
        {
          ...(options.childProfileId ? { childProfileId: options.childProfileId } : {}),
          // The pictures were saved a moment ago. If another tab deletes one before the board is
          // stored, the board's own transaction puts it back.
          // Restore each from the template's own record: a teacher's rename, starring or extra
          // keywords on the earlier record are metadata of a picture that was deleted since.
          ensureSymbols: [...records].map(([step, record]) => templateRecord(step, record)),
        },
        (board) => fillBoard(board, template, (step) => records.get(step)!.id),
      );
  }

  private async saveSymbol(
    step: TemplateStep,
    options: Parameters<ArasaacClient['imageUrl']>[1],
    network: AbortController,
  ): Promise<SymbolRecord> {
    const arasaacId = pinnedId(step.word);
    if (!arasaacId) throw new Error(`Немає піктограми для «${step.word}».`);
    const labelUk = resolveVocabularyEntry(step.word)!.uk;
    const pick = {
      arasaacId,
      labelUk,
      imageUrl: this.client.imageUrl(arasaacId, options),
      matchedBy: 'pinned' as const,
    };
    try {
      return await this.library.save(pick, undefined, network.signal);
    } catch (error) {
      if (error instanceof ArasaacTimeoutError) network.abort();
      // Offline: keep the remote address; the picture is fetched when the board is opened online.
      const id = pictogramId(pick);
      // Check and insert atomically so a concurrent save of the same symbol is never overwritten.
      const record: SymbolRecord = {
        id,
        source: 'arasaac',
        sourceId: String(arasaacId),
        labelUk,
        keywords: [labelUk],
        imageUrl: pick.imageUrl,
        attribution: ARASAAC_ATTRIBUTION,
        lastUsedAt: Date.now(),
      };
      return this.db.transaction('rw', this.db.symbols, async () => {
        const existing = await this.db.symbols.get(id);
        if (existing) return existing;
        await this.db.symbols.add(record);
        return record;
      });
    }
  }
}
