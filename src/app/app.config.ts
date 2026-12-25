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
import { ignoreHeldKeys } from './core/held-key';
import { PageFocus } from './core/page-focus';
import { sweepIfOnlyTab } from './core/services/only-tab';
import { routes } from './app.routes';
import { KidLock } from './features/kid-home/kid-lock';

/** Late enough not to compete with the first page. */
const PICTURE_BACKFILL_DELAY_MS = 3000;

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideAppInitializer(() => inject(KidLock).start()),
    provideAppInitializer(() => focusClickedControls(inject(DOCUMENT))),
    provideAppInitializer(() => ignoreHeldKeys(inject(DOCUMENT))),
    provideAppInitializer(() => inject(PageFocus).start()),
    // Sweeps unused recordings and asks the browser to keep the data. Not awaited, and the database
    // library they need stays out of the first download. The tab takes its lock at once.
    provideAppInitializer(() => {
      const injector = inject(Injector);
      const jobs = import('./core/services/start-up-storage');
      sweepIfOnlyTab(async () => {
        const { sweepRecordings } = await jobs;
        return () => sweepRecordings(injector);
      });
      jobs.then(
        ({ keepStorage }) => keepStorage(injector),
        () => undefined,
      );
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
