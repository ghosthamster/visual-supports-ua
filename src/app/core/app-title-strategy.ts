import { DOCUMENT, inject, Injectable } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { ActivatedRouteSnapshot, RouterStateSnapshot, TitleStrategy } from '@angular/router';

export const APP_TITLE = 'Візуальні підтримки';
export const SITE_ORIGIN = 'https://visualhelp.party';

/** Sections with their own public page; everything else (boards, imports) counts as the home page. */
const CANONICAL_SECTIONS = [
  'templates',
  'stories',
  'activities',
  'talk',
  'scales',
  'shelter',
  'passports',
  'paper',
  'syllables',
  'keyrings',
  'number-shapes',
  'games',
  'sets',
  'symbols',
  'vocabulary',
  'timer',
  'themes',
  'about',
];

@Injectable({ providedIn: 'root' })
export class AppTitleStrategy extends TitleStrategy {
  private readonly title = inject(Title);
  private readonly document = inject(DOCUMENT);

  override updateTitle(snapshot: RouterStateSnapshot): void {
    const routeTitle = this.buildTitle(snapshot) ?? this.deepestDataTitle(snapshot.root);
    this.title.setTitle(routeTitle ? `${routeTitle} — ${APP_TITLE}` : APP_TITLE);
    this.updateCanonical(snapshot.url);
  }

  /**
   * Keeps <link rel="canonical"> and og:url in step with the page, so every section is indexed
   * and shared as itself.
   */
  private updateCanonical(url: string): void {
    const section = url.split(/[?#]/)[0].split('/').filter(Boolean)[0] ?? '';
    const path = CANONICAL_SECTIONS.includes(section) ? `/${section}` : '/';
    const href = `${SITE_ORIGIN}${path}`;
    this.document.querySelector('link[rel="canonical"]')?.setAttribute('href', href);
    this.document.querySelector('meta[property="og:url"]')?.setAttribute('content', href);
  }

  private deepestDataTitle(route: ActivatedRouteSnapshot): string | undefined {
    let current: ActivatedRouteSnapshot | null = route;
    let found: string | undefined;
    while (current) {
      const candidate = current.data['title'];
      if (typeof candidate === 'string' && candidate.trim()) {
        found = candidate.trim();
      }
      current = current.firstChild;
    }
    return found;
  }
}
