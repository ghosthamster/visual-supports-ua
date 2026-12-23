import { inject, Injectable, Injector } from '@angular/core';
import { ScaleRepository } from '../../core/services/scale-repository';
import { ShelterPackService } from '../../core/services/shelter-pack.service';
import { TalkBoardRepository } from '../../core/services/talk-board-repository';
import { VocabularyService } from '../../core/services/vocabulary.service';
import { SHELTER_SLOTS, type ShelterSlot, shelterSlotId } from '../../core/shelter-pack';
import { BoardTemplateService } from '../library/board-template.service';
import { FEATURED_TEMPLATES } from '../library/board-templates';
import { starter, TOPICS } from '../talk/topics';
import {
  SHELTER_BOARD_TEMPLATE_ID,
  SHELTER_SCALE_TEMPLATE,
  SHELTER_STORY_TEMPLATE_IDS,
  SHELTER_TALK_TOPIC_TITLE,
} from './shelter-data';

/** Name of the Web Lock that lets one tab at a time build or repair the pack. */
export const SHELTER_LOCK_NAME = 'vs-ua-shelter-pack';

export interface ShelterBuildResult {
  /** Slots that were made. */
  readonly created: readonly ShelterSlot[];
  /** Slots that could not be made; the pack keeps the ones that were. */
  readonly failed: readonly ShelterSlot[];
  /** The first error, for `saveErrorMessage`. */
  readonly error?: unknown;
}

/**
 * Makes the teacher's own copies of the shelter supports and points the pack at them. Each copy is
 * an ordinary board, talk board, scale or story, made by the same code as the ready-made lists, so
 * it can be edited, printed and backed up like any other.
 *
 * - An item and its pointer are written in one transaction, so a failure half way keeps what was
 *   made and never leaves a copy that nothing points at.
 * - A slot is only filled while it is still empty at that moment: an item another tab chose wins.
 * - Making a slot is idempotent: a slot that already points at a stored item is left alone.
 * - One build runs at a time: in this tab through a shared promise, across tabs through a Web Lock
 *   (where the browser has none, the tab guard still stops a double click).
 */
@Injectable({ providedIn: 'root' })
export class ShelterPackBuilder {
  private readonly injector = inject(Injector);
  private readonly pack = inject(ShelterPackService);
  private readonly boards = inject(BoardTemplateService);
  private readonly talkBoards = inject(TalkBoardRepository);
  private readonly scales = inject(ScaleRepository);
  private readonly vocabulary = inject(VocabularyService);
  private running: Promise<ShelterBuildResult> | undefined;

  /** «Створити набір»: makes every slot that points at nothing. */
  createAll(): Promise<ShelterBuildResult> {
    return this.exclusive(async () => {
      const result = new Outcome();
      // The slots are made one after another: a stalled network must not be waited for in each.
      const network = new AbortController();
      for (const slot of SHELTER_SLOTS) {
        if (shelterSlotId(await this.pack.read(), slot)) continue;
        await result.attempt(slot, () => this.make(slot, false, network));
      }
      return result.done();
    });
  }

  /**
   * «Створити знову» (or «Створити» for a slot that was never made): makes the slot's item unless
   * the slot already points at a stored one, which another tab may have just made.
   */
  recreate(slot: ShelterSlot): Promise<ShelterBuildResult> {
    return this.exclusive(async () => {
      const result = new Outcome();
      const id = shelterSlotId(await this.pack.read(), slot);
      if (id && (await this.pack.exists(slot, id))) return result.done();
      await result.attempt(slot, () => this.make(slot, true));
      return result.done();
    });
  }

  private exclusive(work: () => Promise<ShelterBuildResult>): Promise<ShelterBuildResult> {
    // A second click, or a second caller in this tab, joins the build that is already running.
    if (this.running) return this.running;
    const run = this.withLock(work).finally(() => {
      if (this.running === run) this.running = undefined;
    });
    this.running = run;
    return run;
  }

  private async withLock(work: () => Promise<ShelterBuildResult>): Promise<ShelterBuildResult> {
    const locks = globalThis.navigator?.locks;
    if (!locks?.request) return work();
    let started = false;
    try {
      return await locks.request(SHELTER_LOCK_NAME, () => {
        started = true;
        return work();
      });
    } catch (error) {
      // A browser that refuses the request (an insecure context): the tab guard above still holds.
      if (!started) return work();
      throw error;
    }
  }

  /** True when this call made the slot's item; false when the slot was filled meanwhile. */
  private async make(
    slot: ShelterSlot,
    replaceMissing: boolean,
    network?: AbortController,
  ): Promise<boolean> {
    // Anything that needs the network happens here, before the transaction starts.
    const create = await this.prepare(slot, network);
    return !!(await this.pack.fillSlot(slot, create, { replaceMissing }));
  }

  /** Gets everything ready; the returned step only writes to the database. */
  private async prepare(
    slot: ShelterSlot,
    network?: AbortController,
  ): Promise<() => Promise<{ id: string }>> {
    switch (slot) {
      case 'board': {
        const template = FEATURED_TEMPLATES.find((t) => t.id === SHELTER_BOARD_TEMPLATE_ID);
        if (!template) throw new Error('Немає шаблону розкладу для укриття.');
        return this.boards.prepare(template, { network });
      }
      case 'talk': {
        const topic = TOPICS.find((t) => t.title === SHELTER_TALK_TOPIC_TITLE);
        if (!topic) throw new Error('Немає теми «Укриття» для дошки спілкування.');
        const { cells, pictures } = starter(topic);
        return () => this.talkBoards.create(topic.title, cells, pictures);
      }
      case 'scale': {
        // The scale templates are a lazy chunk, loaded only when the pack needs them. The
        // dictionary only adds search keywords to the pictures; without it the scale is still made.
        const { buildScaleFromTemplate } = await import('../scales/scale-templates');
        const dictionary = await this.vocabulary.load().catch(() => undefined);
        const options = buildScaleFromTemplate(SHELTER_SCALE_TEMPLATE, dictionary);
        return () => this.scales.create(options);
      }
      case 'story0':
      case 'story1': {
        const templateId = SHELTER_STORY_TEMPLATE_IDS[slot === 'story0' ? 0 : 1];
        // ~100 kB of story texts: loaded on the click, never with the page.
        const [{ STORY_TEMPLATES }, { StoryTemplateService }] = await Promise.all([
          import('../stories/story-templates'),
          import('../stories/story-template.service'),
        ]);
        const template = STORY_TEMPLATES.find((t) => t.id === templateId);
        if (!template) throw new Error('Немає соціальної історії для укриття.');
        return this.injector.get(StoryTemplateService).prepare(template, { network });
      }
    }
  }
}

/** Collects what happened to each slot, so one failure does not stop the others. */
class Outcome {
  private readonly created: ShelterSlot[] = [];
  private readonly failed: ShelterSlot[] = [];
  private error: unknown;

  async attempt(slot: ShelterSlot, work: () => Promise<boolean>): Promise<void> {
    try {
      if (await work()) this.created.push(slot);
    } catch (error) {
      this.failed.push(slot);
      this.error ??= error;
    }
  }

  done(): ShelterBuildResult {
    return {
      created: this.created,
      failed: this.failed,
      ...(this.failed.length ? { error: this.error } : {}),
    };
  }
}
