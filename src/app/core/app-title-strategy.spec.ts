import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { provideRouter, Router, TitleStrategy } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { routes } from '../app.routes';
import { APP_TITLE, AppTitleStrategy } from './app-title-strategy';

describe('AppTitleStrategy', () => {
  it('sets the document title from route title and data.title across navigations', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes),
        { provide: TitleStrategy, useClass: AppTitleStrategy },
      ],
    });

    const router = TestBed.inject(Router);
    const title = TestBed.inject(Title);

    await router.navigateByUrl('/about');
    expect(title.getTitle()).toBe(`Про проєкт — ${APP_TITLE}`);

    await router.navigateByUrl('/');
    expect(title.getTitle()).toBe(`Мої дошки — ${APP_TITLE}`);
  });
});
