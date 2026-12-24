import type { Injector } from '@angular/core';
import { RecordingRepository } from './recording-repository';
import { StorageHealthService } from './storage-health.service';

// The start-up jobs that need the database library. `app.config.ts` loads this file with
// `import()`, which keeps that library, about a quarter of the code, out of the first download.

/** Deletes unused recordings. Call it only through `sweepIfOnlyTab`. */
export function sweepRecordings(injector: Injector): Promise<unknown> {
  return injector.get(RecordingRepository).sweepOrphans();
}

/** Asks the browser to keep the teacher's data once there is some. */
export function keepStorage(injector: Injector): void {
  injector.get(StorageHealthService).start();
}
