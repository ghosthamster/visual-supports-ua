import { inject, Injectable } from '@angular/core';
import { ARASAAC_ATTRIBUTION, type Story, type SymbolRecord } from '../../core/models';
import { APP_DB } from '../../core/services/app-db';
import { ArasaacClient, ArasaacTimeoutError } from '../../core/services/arasaac-client';
import { DEFAULT_SETTINGS, SettingsService } from '../../core/services/settings.service';
import { StoryRepository } from '../../core/services/story-repository';
import { pictogramId, SymbolLibraryService } from '../../core/services/symbol-library.service';
import { resolveVocabularyEntry } from '../card-sets/card-sets.data';
import { storyTemplatePinnedId, type StoryTemplate } from './story-templates';

/** State of the link to the reader on a ready story's page: Back works also after a reload. */
export const FROM_READY_PAGE = 'fromReadyPage';

/** Reading a ready story needs no storage, so a storage that does not answer delays it only so long. */
const SETTINGS_WAIT_MS = 1_000;

@Injectable({ providedIn: 'root' })
export class StoryTemplateService {
  private readonly stories = inject(StoryRepository);
  private readonly library = inject(SymbolLibraryService);
  private readonly client = inject(ArasaacClient);
  private readonly settings = inject(SettingsService);
  private readonly db = inject(APP_DB);

  /**
   * The story as a copy of it would look, for reading it without one: nothing is stored. The words
   * stand for the ids of the pictures, which come by address.
   */
  async view(template: StoryTemplate): Promise<{ story: Story; pictures: Map<string, string> }> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const { fontFamily, letterCase, skin, hair } = await Promise.race([
      this.settings.load().catch(() => DEFAULT_SETTINGS),
      new Promise<typeof DEFAULT_SETTINGS>((resolve) => {
        timer = setTimeout(() => resolve(DEFAULT_SETTINGS), SETTINGS_WAIT_MS);
      }),
    ]);
    clearTimeout(timer);
    const words = new Set(template.pages.flatMap((page) => [...page.words]));
    return {
      story: {
        id: template.id,
        title: template.title,
        pages: template.pages.map(({ words, text }) => ({ symbolIds: [...words], text })),
        style: { fontSize: 'L', letterCase, fontFamily },
        createdAt: 0,
        updatedAt: 0,
      },
      pictures: new Map(
        [...words].map((word) => [
          word,
          this.client.imageUrl(storyTemplatePinnedId(word)!, { skin, hair }),
        ]),
      ),
    };
  }

  /** Creates a story from a starter template and saves all referenced symbols locally. */
  async create(template: StoryTemplate, options: { childProfileId?: string } = {}): Promise<Story> {
    return (await this.prepare(template, options))();
  }

  /**
   * Saves the template's pictures (which may use the network) and returns the step that stores the
   * story. That step only writes to the database, so a caller can run it inside its own
   * transaction, together with other writes that must stand or fall with the story.
   *
   * The first picture that times out aborts `network`, and every picture still wanted keeps only
   * its address. Pass one controller to several calls to share that between them.
   */
  async prepare(
    template: StoryTemplate,
    options: { childProfileId?: string; network?: AbortController } = {},
  ): Promise<() => Promise<Story>> {
    const { skin, hair } = await this.settings.load();
    const network = options.network ?? new AbortController();
    const uniqueWords = [...new Set(template.pages.flatMap((page) => [...page.words]))];
    const wordToRecord = new Map<string, SymbolRecord>();

    await Promise.all(
      uniqueWords.map(async (word) => {
        wordToRecord.set(word, await this.saveSymbol(word, { skin, hair }, network));
      }),
    );

    const ensureSymbols = [...wordToRecord.values()];
    return () =>
      this.stories.create(
        options.childProfileId
          ? { childProfileId: options.childProfileId, ensureSymbols }
          : { ensureSymbols },
        (story) => ({
          ...story,
          title: template.title,
          pages: template.pages.map((page) => ({
            symbolIds: page.words.map((word) => wordToRecord.get(word)!.id),
            text: page.text,
          })),
        }),
      );
  }

  private async saveSymbol(
    word: string,
    options: Parameters<ArasaacClient['imageUrl']>[1],
    network: AbortController,
  ): Promise<SymbolRecord> {
    const arasaacId = storyTemplatePinnedId(word);
    if (!arasaacId) throw new Error(`Немає піктограми для «${word}».`);
    const labelUk = resolveVocabularyEntry(word)!.uk;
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
      const id = pictogramId(pick);
      const fallback: SymbolRecord = {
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
        await this.db.symbols.add(fallback);
        return fallback;
      });
    }
  }
}
