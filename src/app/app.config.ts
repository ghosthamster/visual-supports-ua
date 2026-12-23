import {
  ApplicationConfig,
  DOCUMENT,
  inject,
  Injector,
  isDevMode,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideRouter, TitleStrategy, withInMemoryScrolling } from '@angular/router';
import { provideServiceWorker } from '@angular/service-worker';
import { AppTitleStrategy } from './core/app-title-strategy';
import { focusClickedControls } from './core/click-focus';
import { routes } from './app.routes';
import { RecordingRepository } from './core/services/recording-repository';
import { StorageHealthService } from './core/services/storage-health.service';
import { KidLock } from './features/kid-home/kid-lock';

/** Late enough not to compete with the first page. */
const PICTURE_BACKFILL_DELAY_MS = 3000;

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideAppInitializer(() => inject(KidLock).start()),
    provideAppInitializer(() => focusClickedControls(inject(DOCUMENT))),
    // Not awaited, so it never delays start-up: it only starts the sweep.
    provideAppInitializer(() => {
      inject(RecordingRepository).sweepOrphansAtStartup();
    }),
    // Asks the browser to keep the teacher's data once there is some. Not awaited either.
    provideAppInitializer(() => {
      inject(StorageHealthService).start();
    }),
    // Stores the images of ready-made and restored pictures, for offline use. Not awaited, and its
    // code stays out of the first download.
    provideAppInitializer(() => {
      const injector = inject(Injector);
      setTimeout(() => {
        import('./core/services/picture-backfill').then(
          ({ PictureBackfill }) => injector.get(PictureBackfill).start(),
          () => undefined,
        );
      }, PICTURE_BACKFILL_DELAY_MS);
    }),
    provideRouter(
      routes,
      withInMemoryScrolling({
        anchorScrolling: 'enabled',
        scrollPositionRestoration: 'enabled',
      }),
    ),
    { provide: TitleStrategy, useClass: AppTitleStrategy },
    provideServiceWorker('ngsw-worker.js', {
      enabled: !isDevMode(),
      registrationStrategy: 'registerWhenStable:30000',
    }),
  ],
};
