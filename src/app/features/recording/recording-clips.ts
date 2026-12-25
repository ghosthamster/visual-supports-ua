import { signal } from '@angular/core';
import type { RecordingRepository } from '../../core/services/recording-repository';

/**
 * The teacher's recordings for the board, scale or story that is shown, preloaded when the show mode
 * opens. `get` hands back the clip at once when it is loaded (playing inside the tap keeps
 * iOS happy), or a promise while it is still loading.
 */
export class RecordingClips {
  private readonly clips = signal<Map<string, Blob> | undefined>(new Map());
  private loading: Promise<Map<string, Blob>> = Promise.resolve(new Map());
  private generation = 0;
  private key = '';

  /** Starts loading these ids; a newer call supersedes an older one that is still running. */
  load(repo: RecordingRepository, ids: readonly string[]): void {
    const key = JSON.stringify([...ids].sort());
    // The board changed in some other way (a sound toggle): keep what is already loaded.
    if (key === this.key && this.generation > 0) return;
    this.key = key;
    const generation = ++this.generation;
    if (!ids.length) {
      const empty = new Map<string, Blob>();
      this.clips.set(empty);
      this.loading = Promise.resolve(empty);
      return;
    }
    this.clips.set(undefined);
    this.loading = repo.blobs(ids).catch(() => new Map<string, Blob>());
    void this.loading.then((clips) => {
      if (generation === this.generation) this.clips.set(clips);
    });
  }

  /** Stops an unfinished load from being applied (the show mode was closed). */
  dispose(): void {
    this.generation++;
  }

  /** A pending load may still supply the clip. */
  missing(id: string): boolean {
    return this.clips()?.has(id) === false;
  }

  /** True when there is a clip to play, or one may still load. */
  has(id: string | undefined): boolean {
    return !!id && !this.missing(id);
  }

  get(id: string | undefined): Blob | Promise<Blob | undefined> | undefined {
    if (!id) return undefined;
    const clips = this.clips();
    if (clips) return clips.get(id);
    // Also when another board has been opened meanwhile: a word of a sentence keeps its recording.
    return this.loading.then((clips) => clips.get(id));
  }
}
