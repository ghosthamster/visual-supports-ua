import { inject, Injectable } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { ActivatedRouteSnapshot, RouterStateSnapshot, TitleStrategy } from '@angular/router';

export const APP_TITLE = 'Візуальні підтримки';

@Injectable({ providedIn: 'root' })
export class AppTitleStrategy extends TitleStrategy {
  private readonly title = inject(Title);

  override updateTitle(snapshot: RouterStateSnapshot): void {
    const routeTitle = this.buildTitle(snapshot) ?? this.deepestDataTitle(snapshot.root);
    this.title.setTitle(routeTitle ? `${routeTitle} — ${APP_TITLE}` : APP_TITLE);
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
