import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { liveQuery } from 'dexie';
import { onDataCleared } from '../../core/data-cleared';
import {
  WorksheetChangedError,
  WorksheetRepository,
} from '../../core/services/worksheet-repository';
import { saveErrorMessage } from '../../core/storage-errors';
import { type Worksheet, type WorksheetContent, worksheetSymbolIds } from '../../core/worksheet';

const AUTOSAVE_DEBOUNCE_MS = 250;
/** `info` of the navigation right after «Зберегти завдання». */
export const JUST_SAVED = 'worksheet-saved';
const NOT_FOUND = 'Завдання не знайдено. Можливо, його видалено або збережено в іншому браузері.';

/**
 * One opened saved worksheet. It stores the changes of the page by itself, and follows the stored
 * one: a version from another tab opens again when nothing here is unsaved; else both stay, and the
 * teacher can save this one as a new worksheet.
 */
@Injectable()
export class WorksheetSession {
  private readonly repo = inject(WorksheetRepository);

  /** What the page starts from. A new object means: start again. */
  readonly loaded = signal<Worksheet | undefined>(undefined);
  /** Why there is nothing to show. */
  readonly error = signal('');
  readonly status = signal<'saved' | 'saving' | 'failed' | 'conflict' | 'deleted'>('saved');
  /** The stored title: an empty one is not stored. */
  readonly title = signal('');
  /** Something the teacher should check, such as a picture that is gone. */
  readonly note = signal('');
  /** Saved from the draft a moment ago: the page says so once. */
  justSaved = false;

  private readonly saveError = signal('');
  readonly problem = computed(() => {
    const again = 'Зберегти як нове завдання';
    switch (this.status()) {
      case 'failed':
        return { message: this.saveError(), action: 'Зберегти ще раз' };
      case 'conflict':
        return {
          message: 'Це завдання змінено в іншій вкладці, тому ваші останні зміни не збережено.',
          action: again,
        };
      case 'deleted':
        return { message: 'Це завдання видалено в іншій вкладці.', action: again };
      default:
        return undefined;
    }
  });

  private id = '';
  /** Changes with the opened worksheet, so that a late answer about the last one is dropped. */
  private generation = 0;
  private watching?: { unsubscribe: () => void };
  /** `updatedAt` of the stored version this one goes over. */
  private revision = 0;
  private draft?: WorksheetContent;
  /** The draft as text; undefined until the page has shown what it opened. */
  private seen?: string;
  private unsaved = false;
  private timer?: ReturnType<typeof setTimeout>;
  private saving = Promise.resolve();

  constructor() {
    const destroyRef = inject(DestroyRef);
    // Data erased on purpose must not come back from here.
    destroyRef.onDestroy(onDataCleared(() => this.forget(NOT_FOUND)));
    destroyRef.onDestroy(() => {
      void this.flush();
      this.watching?.unsubscribe();
    });
  }

  open(id: string): void {
    this.watching?.unsubscribe();
    this.forget('');
    this.id = id;
    this.watching = liveQuery(() => this.repo.get(id)).subscribe({
      next: () => void this.follow(),
      error: () => this.failToOpen(),
    });
  }

  /** The page shows this now. The first call after opening is what was opened, not a change. */
  change(content: WorksheetContent): void {
    const text = JSON.stringify(content);
    if (text === this.seen) return;
    const first = this.seen === undefined;
    this.seen = text;
    this.draft = content;
    if (first) return;
    this.unsaved = true;
    this.note.set('');
    if (this.lost()) return;
    this.status.set('saving');
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), AUTOSAVE_DEBOUNCE_MS);
  }

  /** Stores at once what waits; resolves when everything asked for so far is written. */
  flush(): Promise<void> {
    clearTimeout(this.timer);
    if (this.unsaved && !this.lost()) this.saving = this.saving.then(() => this.write());
    return this.saving;
  }

  /** «Зберегти як нове завдання»: the id of the new one. */
  async saveAsNew(): Promise<string | undefined> {
    const { draft } = this;
    if (!draft) return undefined;
    // Taken at once: a double tap must not make two.
    this.draft = undefined;
    try {
      const { id } = await this.repo.create(this.storable(draft));
      this.unsaved = false;
      this.draft = undefined;
      this.justSaved = true;
      return id;
    } catch (error) {
      this.draft ??= draft;
      this.note.set(saveErrorMessage(error, 'Не вдалося зберегти завдання.'));
      return undefined;
    }
  }

  hasUnsaved(): boolean {
    return this.unsaved || this.status() === 'saving' || this.untitled();
  }

  async canLeave(): Promise<boolean> {
    let write: Promise<void>;
    do {
      write = this.flush();
      await write;
    } while (write !== this.saving || (this.unsaved && this.status() === 'saving'));
    if (this.unsaved) {
      if (!confirm('Зміни не збережено. Вийти без збереження?')) return false;
      this.unsaved = false;
      return true;
    }
    return (
      !this.untitled() || confirm('Збережено не все. Введіть назву завдання. Вийти без цього?')
    );
  }

  private untitled(): boolean {
    return !!this.draft && !this.draft.title.trim();
  }

  /** An empty title keeps its last stored text, and never holds back the other changes. */
  private storable(draft: WorksheetContent): WorksheetContent {
    return { ...draft, title: draft.title.trim() || this.title() };
  }

  /** Nothing can be stored over the stored worksheet any more. */
  private lost(): boolean {
    return this.status() === 'conflict' || this.status() === 'deleted';
  }

  private async write(): Promise<void> {
    const { generation, draft } = this;
    if (!draft || !this.unsaved || this.lost()) return;
    // A change made while this is written sets it again.
    this.unsaved = false;
    this.status.set('saving');
    try {
      const saved = await this.repo.save(this.id, this.storable(draft), this.revision);
      if (generation !== this.generation) return;
      this.revision = saved.updatedAt;
      this.title.set(saved.title);
      if (this.unsaved) return;
      this.status.set('saved');
      const kept = new Set(worksheetSymbolIds(saved));
      if (worksheetSymbolIds(draft).every((id) => kept.has(id))) return;
      this.take(saved);
      this.note.set('Деякі малюнки видалено з бібліотеки, тому їх прибрано із завдання.');
    } catch (error) {
      if (generation !== this.generation) return;
      clearTimeout(this.timer);
      this.unsaved = true;
      if (error instanceof WorksheetChangedError) {
        this.status.set(error.deleted ? 'deleted' : 'conflict');
        return;
      }
      this.saveError.set(saveErrorMessage(error, 'Не вдалося зберегти зміни.'));
      this.status.set('failed');
    }
  }

  /** The stored worksheet changed, maybe by a write from here. */
  private async follow(): Promise<void> {
    const { generation, id } = this;
    try {
      let stored: Worksheet | undefined;
      let write: Promise<void>;
      // A write from here must first say its date, or it looks like one from another tab.
      do {
        write = this.saving;
        await write;
        stored = await this.repo.get(id);
        if (generation !== this.generation) return;
      } while (write !== this.saving);
      if (!stored) {
        clearTimeout(this.timer);
        if (this.loaded()) this.status.set('deleted');
        else this.error.set(NOT_FOUND);
      } else if (this.loaded() && stored.updatedAt === this.revision) {
        // Deleted in another tab, and the teacher took that back.
        if (this.status() !== 'deleted') return;
        this.status.set(this.unsaved ? 'saving' : 'saved');
        void this.flush();
      } else if (this.unsaved) {
        clearTimeout(this.timer);
        this.status.set('conflict');
      } else this.take(stored);
    } catch {
      if (generation === this.generation) this.failToOpen();
    }
  }

  private take(stored: Worksheet): void {
    clearTimeout(this.timer);
    this.revision = stored.updatedAt;
    this.title.set(stored.title);
    this.draft = undefined;
    this.seen = undefined;
    this.unsaved = false;
    this.note.set('');
    this.error.set('');
    this.status.set('saved');
    this.loaded.set(stored);
  }

  private failToOpen(): void {
    if (!this.loaded()) this.error.set('Не вдалося відкрити завдання. Оновіть сторінку.');
  }

  private forget(error: string): void {
    this.generation++;
    clearTimeout(this.timer);
    this.draft = undefined;
    this.seen = undefined;
    this.unsaved = false;
    this.status.set('saved');
    this.loaded.set(undefined);
    this.error.set(error);
  }
}
