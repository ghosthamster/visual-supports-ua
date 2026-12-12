import type { RecordingRepository } from '../../core/services/recording-repository';

/**
 * The teacher's recordings for the board or scale that is shown, preloaded when the show mode
 * opens. `get` hands back the clip at once when it is loaded (playing inside the tap keeps
 * iOS happy), or a promise while it is still loading.
 */
export class RecordingClips {
  private clips: Map<string, Blob> | undefined = new Map();
  private loading: Promise<Map<string, Blob>> = Promise.resolve(new Map());
  private generation = 0;
  private key = '';

  /** Starts loading these ids; a newer call supersedes an older one that is still running. */
  load(repo: RecordingRepository, ids: readonly string[]): void {
    const key = [...ids].sort().join('|');
    // The board changed in some other way (a sound toggle): keep what is already loaded.
    if (key === this.key && this.generation > 0) return;
    this.key = key;
    const generation = ++this.generation;
    if (!ids.length) {
      this.clips = new Map();
      this.loading = Promise.resolve(this.clips);
      return;
    }
    this.clips = undefined;
    this.loading = repo.blobs(ids).catch(() => new Map<string, Blob>());
    void this.loading.then((clips) => {
      if (generation === this.generation) this.clips = clips;
    });
  }

  /** Stops an unfinished load from being applied (the show mode was closed). */
  dispose(): void {
    this.generation++;
  }

  get(id: string | undefined): Blob | Promise<Blob | undefined> | undefined {
    if (!id) return undefined;
    if (this.clips) return this.clips.get(id);
    const generation = this.generation;
    return this.loading.then((clips) =>
      generation === this.generation ? clips.get(id) : undefined,
    );
  }
}
