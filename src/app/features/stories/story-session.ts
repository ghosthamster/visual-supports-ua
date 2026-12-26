import { leaveShelterShow } from '../../core/shelter-show-navigation';
import { Location } from '@angular/common';
import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import type { Story, SymbolRecord } from '../../core/models';
import { recordingIdsOf, type RecordingRecord } from '../../core/recording';
import {
  StoryConflictError,
  StoryDeletedError,
  StoryRepository,
} from '../../core/services/story-repository';
import { SymbolLibraryService } from '../../core/services/symbol-library.service';
import { KidSession, kidReturnQuery } from '../kid-home/kid-session';
import { FROM_READY_PAGE, StoryTemplateService } from './story-template.service';
import { findStoryTemplate } from './story-templates';

interface Picture {
  url: string;
  label: string;
  cached: boolean;
}

/** One instance per routed story page. Handles loading, symbol image URLs, and serialized autosave. */
@Injectable()
export class StorySession {
  private readonly repository = inject(StoryRepository);
  private readonly library = inject(SymbolLibraryService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly location = inject(Location);
  private readonly kidSession = inject(KidSession);
  private readonly templates = inject(StoryTemplateService);
  /** A ready story, read without a copy: nothing here is stored. */
  private readonly ready = this.route.snapshot.data['ready'] === true;
  private readonly fromKidParam = signal(this.route.snapshot.queryParamMap.get('from') === 'kid');
  /** Opened from the «Укриття» hub: leaving goes back there, whatever the history holds. */
  private readonly fromShelter = signal(
    this.route.snapshot.queryParamMap.get('from') === 'shelter',
  );

  private readonly pictures = signal(new Map<string, Picture | null>());
  private generation = 0;
  private editSeq = 0;
  private pictureRequest = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private pending: (() => Promise<Story>)[] = [];
  private lastSavedAt = 0;
  private saving = Promise.resolve(true);

  readonly canGoBack = !!this.router.currentNavigation()?.previousNavigation;
  readonly fromKid = computed(() => this.kidSession.active() && this.fromKidParam());
  readonly revision = signal(0);
  readonly story = signal<Story | undefined>(undefined);
  readonly error = signal('');
  readonly status = signal<'saved' | 'saving' | 'failed' | 'conflict'>('saved');
  /** Said once when a save had to drop a page recording that no longer exists on this device. */
  readonly notice = signal('');
  /** A remote revision must not move another page under a live microphone. */
  recordingBusy: () => boolean = () => false;
  readonly recordingDrafts = computed(() => {
    this.revision();
    return new Map<string, RecordingRecord>();
  });

  readonly images = computed(() =>
    Object.fromEntries(Array.from(this.pictures(), ([id, picture]) => [id, picture?.url ?? ''])),
  );
  readonly labels = computed(() =>
    Object.fromEntries(
      Array.from(this.pictures(), ([id, picture]) => [id, picture?.label ?? 'символ видалено']),
    ),
  );

  constructor() {
    this.route.queryParamMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      this.fromKidParam.set(params.get('from') === 'kid');
      this.fromShelter.set(params.get('from') === 'shelter');
    });
    this.route.paramMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      const id = params.get('id');
      if (id) void (this.ready ? this.loadReady(id) : this.load(id));
    });
    this.destroyRef.onDestroy(() => {
      this.generation++;
      void this.flush();
      this.releaseUnused(new Set());
    });
  }

  goBack(): void {
    if (this.fromKid()) {
      void this.router.navigate(['/kid'], {
        queryParams: kidReturnQuery(this.route.snapshot.queryParamMap),
        replaceUrl: true,
      });
      return;
    }
    if (this.fromShelter()) {
      leaveShelterShow(this.location, this.router);
      return;
    }
    if (this.ready) {
      const state = this.location.getState() as Record<string, unknown> | null;
      if (state?.[FROM_READY_PAGE]) this.location.back();
      else
        void this.router.navigate(['/stories/ready', this.route.snapshot.paramMap.get('id')], {
          queryParamsHandling: 'preserve',
          replaceUrl: true,
        });
      return;
    }
    const story = this.story();
    if (this.canGoBack) this.location.back();
    else if (story) void this.router.navigate(['/stories', story.id, 'edit'], { replaceUrl: true });
    else void this.router.navigate(['/stories'], { replaceUrl: true });
  }

  missing(symbolId: string): boolean {
    return !!symbolId && this.pictures().get(symbolId) === null;
  }

  /** Ask the browser to confirm closing the tab while edits are unsaved. */
  guardUnload(event: BeforeUnloadEvent): void {
    if (this.status() !== 'saved' || this.pending.length > 0) {
      event.preventDefault();
      event.returnValue = true;
    }
  }

  reload(): Promise<void> {
    const id = this.story()?.id;
    return id ? this.load(id) : Promise.resolve();
  }

  async checkForChanges(): Promise<void> {
    const generation = this.generation;
    const story = this.story();
    if (!story) return;
    try {
      let stored: Story | undefined;
      let saving: Promise<boolean>;
      do {
        saving = this.saving;
        await saving;
        stored = await this.repository.get(story.id);
        if (generation !== this.generation) return;
      } while (this.saving !== saving);
      if (!stored) this.deleted();
      else if (stored.updatedAt > this.lastSavedAt) {
        if (this.pending.length || this.recordingBusy() || this.status() === 'conflict') {
          clearTimeout(this.timer);
          this.status.set('conflict');
        } else {
          await this.load(story.id, stored);
        }
      }
    } catch {
      if (generation === this.generation) this.error.set('Не вдалося перевірити зміни історії.');
    }
  }

  change(story: Story, debounce = 0, picked?: SymbolRecord): void {
    this.editSeq++;
    this.story.set(story);
    this.error.set('');
    const generation = this.generation;
    void this.resolvePictures(story, picked).catch(() => {
      if (generation === this.generation) this.error.set('Не вдалося завантажити символи.');
    });
    this.pending = [
      async () => {
        const saved = await this.repository.save(story, this.lastSavedAt, {
          drafts: this.recordingDrafts(),
        });
        this.dropLostRecordings(story, saved);
        return saved;
      },
    ];
    if (this.status() === 'conflict') return;
    this.status.set('saving');
    clearTimeout(this.timer);
    if (debounce) this.timer = setTimeout(() => void this.flush(), debounce);
    else void this.flush();
  }

  /** Block route changes until the newest edit is saved, or confirm leaving unsaved changes. */
  async canLeave(): Promise<boolean> {
    while (true) {
      const write = this.flush();
      const saved = await write;
      if (this.saving !== write || (saved && this.pending.length)) continue;
      if (saved) return true;
      if (!window.confirm('Не вдалося зберегти зміни. Вийти без збереження?')) return false;
      this.pending = [];
      this.saving = Promise.resolve(true);
      return true;
    }
  }

  flush(): Promise<boolean> {
    clearTimeout(this.timer);
    if (!this.pending.length) return this.saving;
    if (this.status() !== 'conflict') this.status.set('saving');
    this.saving = this.saving.then(async () => {
      if (this.status() === 'conflict') return false;
      const generation = this.generation;
      try {
        for (const write of this.pending.slice()) {
          const saved = await write();
          if (generation !== this.generation) return true;
          this.lastSavedAt = saved.updatedAt;
          if (this.pending[0] === write) this.pending.shift();
        }
        if (!this.pending.length) this.status.set('saved');
        return true;
      } catch (error) {
        if (generation !== this.generation) return true;
        if (error instanceof StoryDeletedError) {
          this.deleted();
          return true;
        }
        if (error instanceof StoryConflictError) {
          clearTimeout(this.timer);
          this.status.set('conflict');
          return false;
        }
        this.status.set('failed');
        return false;
      }
    });
    return this.saving;
  }

  /** The repository drops references to recordings that are gone; do the same in the editor. */
  private dropLostRecordings(sent: Story, saved: Story): void {
    const kept = new Set(recordingIdsOf(saved.pages));
    const lost = new Set(recordingIdsOf(sent.pages).filter((id) => !kept.has(id)));
    if (!lost.size) return;
    this.story.update((latest) =>
      latest && latest.id === saved.id
        ? {
            ...latest,
            pages: latest.pages.map((page) => {
              if (!page.recordingId || !lost.has(page.recordingId)) return page;
              const { recordingId, ...rest } = page;
              void recordingId;
              return rest;
            }),
          }
        : latest,
    );
    this.notice.set('Запис голосу не знайдено на цьому пристрої. За потреби запишіть голос знову.');
  }

  private deleted(): void {
    this.generation++;
    clearTimeout(this.timer);
    this.pending = [];
    this.saving = Promise.resolve(true);
    this.status.set('saved');
    this.story.set(undefined);
    this.releaseUnused(new Set());
    this.error.set('Цю історію видалено.');
  }

  private async loadReady(id: string): Promise<void> {
    const generation = ++this.generation;
    this.revision.update((value) => value + 1);
    this.story.set(undefined);
    this.error.set('');
    const template = findStoryTemplate(id);
    if (!template) {
      this.error.set('Історію не знайдено. Можливо, адресу скопійовано не повністю.');
      return;
    }
    const { story, pictures } = await this.templates.view(template);
    if (generation !== this.generation) return;
    this.pictures.set(
      new Map([...pictures].map(([word, url]) => [word, { url, label: word, cached: false }])),
    );
    this.story.set(story);
    // The next pages need no network then: the connection may be gone by the time they are read.
    for (const url of pictures.values()) {
      const image = new Image();
      image.crossOrigin = 'anonymous';
      image.src = url;
    }
  }

  private async load(id: string, stored?: Story): Promise<void> {
    const generation = ++this.generation;
    const editSeq = this.editSeq;
    const keep = this.story()?.id === id;
    if (!keep) {
      clearTimeout(this.timer);
      this.pending = [];
      this.saving = Promise.resolve(true);
      this.revision.update((value) => value + 1);
      this.story.set(undefined);
      this.releaseUnused(new Set());
      this.status.set('saved');
    }
    this.error.set('');
    this.notice.set('');
    try {
      const story = stored ?? (await this.repository.get(id));
      if (generation !== this.generation) return;
      if (!story) {
        if (keep) {
          this.deleted();
        } else {
          this.error.set(
            'Історію не знайдено. Можливо, її видалено або збережено в іншому браузері.',
          );
        }
        return;
      }
      const ids = this.collectSymbolIds(story);
      const fetched = await this.fetchPictureRecords(ids);
      if (generation !== this.generation) return;
      if (keep && (editSeq !== this.editSeq || this.recordingBusy())) {
        // Local edits arrived while the remote revision was loading; enter conflict instead
        // of overwriting the local edit or advancing lastSavedAt over the remote revision.
        clearTimeout(this.timer);
        this.status.set('conflict');
        return;
      }
      clearTimeout(this.timer);
      this.pending = [];
      this.saving = Promise.resolve(true);
      this.lastSavedAt = story.updatedAt;
      this.pictureRequest++;
      this.commitPictures(ids, fetched);
      if (keep) this.revision.update((value) => value + 1);
      this.status.set('saved');
      this.story.set(story);
    } catch {
      if (generation === this.generation) {
        if (keep && (editSeq !== this.editSeq || this.recordingBusy())) {
          clearTimeout(this.timer);
          this.status.set('conflict');
        } else {
          this.error.set('Не вдалося відкрити історію. Спробуйте ще раз.');
        }
      }
    }
  }

  private releaseUnused(ids: Set<string>): void {
    for (const [id, picture] of this.pictures()) {
      if (!ids.has(id) && picture?.cached) this.library.releaseObjectUrl(id);
    }
    if (!ids.size) this.pictures.set(new Map());
  }

  private collectSymbolIds(story: Story): Set<string> {
    const ids = new Set<string>();
    for (const page of story.pages) {
      for (const id of page.symbolIds) {
        if (id) ids.add(id);
      }
    }
    return ids;
  }

  private async fetchPictureRecords(
    ids: Set<string>,
    picked?: SymbolRecord,
  ): Promise<readonly (readonly [string, SymbolRecord | undefined])[]> {
    const previous = this.pictures();
    const toFetch = [...ids].filter((id) => !previous.has(id) || id === picked?.id);
    if (!toFetch.length) return [];
    return Promise.all(
      toFetch.map(
        async (id) => [id, picked?.id === id ? picked : await this.library.get(id)] as const,
      ),
    );
  }

  private commitPictures(
    ids: Set<string>,
    fetched: readonly (readonly [string, SymbolRecord | undefined])[],
    picked?: SymbolRecord,
  ): void {
    const previous = this.pictures();
    const fetchedIds = new Set(fetched.map(([id]) => id));
    const retained = new Set(
      [...ids].filter((id) => previous.has(id) && !fetchedIds.has(id) && id !== picked?.id),
    );
    if (retained.size === ids.size && retained.size === previous.size && !fetched.length) return;
    const next = new Map([...previous].filter(([id]) => retained.has(id)));
    for (const [id, record] of fetched) {
      next.set(
        id,
        record
          ? {
              url: this.library.acquireObjectUrl(record),
              label: record.labelUk,
              cached: !!record.imageBlob,
            }
          : null,
      );
    }
    this.releaseUnused(retained);
    this.pictures.set(next);
  }

  private async resolvePictures(story: Story, picked?: SymbolRecord): Promise<void> {
    const request = ++this.pictureRequest;
    const generation = this.generation;
    const ids = this.collectSymbolIds(story);
    const fetched = await this.fetchPictureRecords(ids, picked);
    if (generation !== this.generation || request !== this.pictureRequest) return;
    this.commitPictures(ids, fetched, picked);
  }
}
