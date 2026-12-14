import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { provideRouter, Router, TitleStrategy } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { routes } from '../app.routes';
import { APP_TITLE, AppTitleStrategy } from './app-title-strategy';

describe('AppTitleStrategy', () => {
  it('sets the document title from route title and data.title across navigations', async () => {
    TestBed.configureTestingModule({
      providers: [provideRouter(routes), { provide: TitleStrategy, useClass: AppTitleStrategy }],
    });

    const router = TestBed.inject(Router);
    const title = TestBed.inject(Title);

    await router.navigateByUrl('/about');
    expect(title.getTitle()).toBe(`Про проєкт — ${APP_TITLE}`);

    await router.navigateByUrl('/');
    expect(title.getTitle()).toBe(`Мої дошки — ${APP_TITLE}`);
  });

  it('points the canonical link at the current section, and at the home page for private routes', async () => {
    const link = document.createElement('link');
    link.rel = 'canonical';
    link.href = 'https://visualhelp.party/';
    document.head.appendChild(link);
    const ogUrl = document.createElement('meta');
    ogUrl.setAttribute('property', 'og:url');
    ogUrl.content = 'https://visualhelp.party/';
    document.head.appendChild(ogUrl);
    TestBed.configureTestingModule({
      providers: [provideRouter(routes), { provide: TitleStrategy, useClass: AppTitleStrategy }],
    });
    const router = TestBed.inject(Router);

    await router.navigateByUrl('/about?x=1#top');
    expect(link.getAttribute('href')).toBe('https://visualhelp.party/about');
    expect(ogUrl.content).toBe('https://visualhelp.party/about');

    await router.navigateByUrl('/templates');
    expect(link.getAttribute('href')).toBe('https://visualhelp.party/templates');

    // Pages that open under a section (the keyring editor, printing) belong to that section.
    await router.navigateByUrl('/passports');
    expect(link.getAttribute('href')).toBe('https://visualhelp.party/passports');
    await router.navigateByUrl('/paper');
    expect(link.getAttribute('href')).toBe('https://visualhelp.party/paper');
    await router.navigateByUrl('/syllables');
    expect(link.getAttribute('href')).toBe('https://visualhelp.party/syllables');
    await router.navigateByUrl('/keyrings');
    expect(link.getAttribute('href')).toBe('https://visualhelp.party/keyrings');
    expect(ogUrl.content).toBe('https://visualhelp.party/keyrings');
    await router.navigateByUrl('/keyrings/abc/print');
    expect(link.getAttribute('href')).toBe('https://visualhelp.party/keyrings');

    await router.navigateByUrl('/board/abc/edit');
    expect(link.getAttribute('href')).toBe('https://visualhelp.party/');
    expect(ogUrl.content).toBe('https://visualhelp.party/');
    link.remove();
    ogUrl.remove();
  });
});
