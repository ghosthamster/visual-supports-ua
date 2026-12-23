import { DOCUMENT, inject, Injectable } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { ActivatedRouteSnapshot, RouterStateSnapshot, TitleStrategy } from '@angular/router';
import sectionTitles from './section-titles.json';

export const APP_TITLE = 'Візуальні підтримки';
export const SITE_ORIGIN = 'https://visualhelp.party';

/** The home page's title says what the site is: it is what people see in search results. */
export const HOME_TITLE = 'Візуальні підтримки українською для дітей з аутизмом';

/**
 * Sections with their own public page, and its title; everything else (boards, imports) counts as
 * the home page. The build writes one HTML file per section from the same list
 * (scripts/public-pages.mjs).
 */
const SECTIONS: Readonly<Record<string, string>> = sectionTitles;

@Injectable({ providedIn: 'root' })
export class AppTitleStrategy extends TitleStrategy {
  private readonly title = inject(Title);
  private readonly document = inject(DOCUMENT);

  override updateTitle(snapshot: RouterStateSnapshot): void {
    const parts = snapshot.url.split(/[?#]/)[0].split('/').filter(Boolean);
    const section = parts.length && Object.hasOwn(SECTIONS, parts[0]) ? parts[0] : undefined;
    const own = section && parts.length === 1 ? SECTIONS[section] : undefined;
    const routeTitle = own ?? this.buildTitle(snapshot) ?? this.deepestDataTitle(snapshot.root);
    if (parts.length) this.title.setTitle(routeTitle ? `${routeTitle} — ${APP_TITLE}` : APP_TITLE);
    else this.title.setTitle(HOME_TITLE);
    this.updateCanonical(this.deepestCanonical(snapshot.root) ?? `/${section ?? ''}`);
  }

  /**
   * Keeps <link rel="canonical"> and og:url in step with the page, so every section is indexed
   * and shared as itself. A public page below a section names its own path in `data.canonical`.
   */
  private updateCanonical(path: string): void {
    const href = `${SITE_ORIGIN}${path}`;
    this.document.querySelector('link[rel="canonical"]')?.setAttribute('href', href);
    this.document.querySelector('meta[property="og:url"]')?.setAttribute('content', href);
  }

  private deepestCanonical(route: ActivatedRouteSnapshot): string | undefined {
    while (route.firstChild) route = route.firstChild;
    const path: unknown = route.data['canonical'];
    return typeof path === 'string' ? path : undefined;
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
