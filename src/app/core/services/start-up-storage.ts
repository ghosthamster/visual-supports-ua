import type { Injector } from '@angular/core';
import { RecordingRepository } from './recording-repository';
import { StorageHealthService } from './storage-health.service';

/**
 * The storage jobs every visit starts with. `app.config.ts` loads this file with `import()`: they
 * are the only start-up code that needs the database library, a third of the first download.
 *
 * Nothing here is awaited. The sweep asks for its lock at once, before an editor can open: every
 * editor needs the database library too, so none can be on the screen before it has loaded.
 */
export function startStorageJobs(injector: Injector): void {
  injector.get(RecordingRepository).sweepOrphansAtStartup();
  // Asks the browser to keep the teacher's data once there is some.
  injector.get(StorageHealthService).start();
}
